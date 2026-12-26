# Clayton Clipper Leash Log (omc5-admin)

An iPhone app for posting Clayton Clipper updates from the construction site. On walks with Piper, Mike records where
the gantry is, how far the span has got, notes and photos, and pushes them straight to the site's `status.yaml` from the
phone. It's the admin app for [molund/omc5](https://github.com/molund/omc5) (the Clayton Clipper site) and lives in this
repo, apart from the site's. It's built with Expo (React Native) and styled with Tailwind (twrnc).

The same app also runs as an artifact in the Claude app, through react-native-web. That's secondary: it's used only when
making changes to the app itself from the Claude iPhone app.

- [Using the Leash Log](#using-the-leash-log): modes, titles, changing what's saved, gantry-cycles.yaml
- [How changes reach the site](#how-changes-reach-the-site): the Leash Log's copy, pushing from the phone and from the Claude
  app, photos
- [Development](#development): running on an iPhone, building the artifact, tests and formatting
- [Code layout](#code-layout)

Further reading: [`docs/velocity-calculation.md`](docs/velocity-calculation.md) (every assumption behind the velocity) and
[`docs/push-session.md`](docs/push-session.md) (what the Claude Code push session does).

## Using the Leash Log

### Modes

| Mode          | What it writes                                                  | The card shows                   |
| ------------- | --------------------------------------------------------------- | -------------------------------- |
| **Check in**  | `updated`, `span`, `hung`                                       | no text, a Trackside button      |
| **Update**    | the same, plus a note: title, summary, photos and paragraphs    | the summary, Comments            |
| **Blog post** | a note keyed by date alone, with `post: true`                   | unchanged                        |
| **Addendum**  | a `follow-up` under an update, and `updated` if it's the newest | the addendum's summary, Comments |

- **Blog post** isn't a tab of its own: it's Update with its Blog post switch on.
- **Addendum** picks today's or yesterday's update (the newest by default), then adds an addendum or edits one it has. Its time
  stamp is on that update's day, or before 7 AM the next morning (a night shift's news after midnight).
  It can move the gantry too. The tab is off when there's no such update.
- **The card** follows its new rule: an entry shows on it only when its time stamp equals `updated`. That rule needs a
  change to `src/ProgressCard.svelte` on the site; until then, the live card keeps showing the newest update's latest
  text.

### The check-in widget

An iOS widget for the Home Screen (small and medium) and CarPlay, which shows the small one (its buttons need a car with
a touchscreen). It shows the gantry's span and the time of its last check-in, and a button for each step of its cycle,
three to a row, each with the span it logs. It starts with the row the gantry is at, two rows at a time, and each step
keeps its column; the arrows at the bottom page on through three spans, the gantry's and the two after it, and back. The
step it's at is outlined in white (dark on a light background); tap it to check in there again. A step that can't be
logged is dimmed, with a tick if it's passed on this span. The rows move on once a check-in is pushed, not when it's
tapped, and the widget goes back to its first page, or the one with the check-in on it, when the app is next open.

A step picked further on is the only one logged: the ones skipped on the way have no record.

- **It holds one check-in at a time**, outlined in blue with blue words, which can be changed until it's pushed: picking
  another step takes its place, with the new tap's time, and the back arrow undoes it. Tapping the logged step again
  changes nothing. To record two steps, push the first before logging the second.
- **The velocity** (spans per week) is beside the span: as it is, or, in blue, as it will be once the picked step is pushed.
  The widget works it out with the app's own calculation, bundled into it by `npm run widget-velocity`
  (`scripts/widget-velocity.mjs`). `npm run ios` and `npm run release` do that too, and the tests fail if it's out of date.
- **Push** is beside the arrows while a step is picked, once "Let the widget push" is on (Settings, under the GitHub token). It
  pushes that check-in alone, without Face ID and with the phone locked, as in the car, then says "Pushed" or why it didn't
  go; one that didn't go stays, to try again. The app follows its landing when it's next open. It says "Push in app" while
  the app has another check-in or a move waiting, which has to go first.
  - The widget has its own copy of the token, readable whenever the phone has been unlocked since it was started. Turning it
    off, or removing the token, deletes that copy.
  - The push is the app's own (`src/lib/widgetPush.js`), run by a small piece of Swift (`scripts/widgetPush.swift`).
    `npm run widget-push` adds both, and the refresh, to expo-widgets' code in `node_modules`, and `npm run ios` and `npm run release`
    do that first.
- **It follows a push until it's live**, its own or the app's: "Pushed", "Checking" (the landing), "Deploying", then "Live",
  in blue beside the time while under way, or what failed (`src/lib/widgetTrack.js`). It looks every few seconds for as long
  as iOS keeps the widget's process going after the push, and asks to be loaded again every minute until it's done; iOS
  decides both, so a stage can show late. A tap on the words looks at once. It gives up after half an hour.
- **A check-in that isn't pushed there joins the waiting changes** when the app is next open, at the quarter hour it was
  tapped. There it's reviewed, edited, discarded and pushed like any other, and swapping or undoing it on the widget swaps or
  removes it there too.
- The widget can't change it any more once a push of it is under way, once it's edited in the app, or once something newer is
  saved on top of it.
- A tap the files have already gone past (the step was posted from somewhere else since) is dropped.
- **It refreshes from main by itself**, without the app or the token, each time iOS loads it again: it asks for every half hour,
  and iOS decides when, less often for a widget that's seldom seen. A picked step, the app's waiting changes and a push of its
  own that's still landing stay on top (`src/lib/widgetRefresh.js`). A push that isn't on main after 15 minutes says "Push
  didn't land, see app". After a tap it doesn't look, so the tap shows at once.
- On the medium size, "to push" counts the waiting changes, with the widget's check-in.

### Its companion: Span progress

A second widget, after the Claude widget it grew out of. A tap anywhere on it turns it between two anchors, and it stays that way:
the stage the gantry is at, with a log of the dates before it, and its arrival at the span, with each stage in the log timed from that
("+1d 2h 15m" after it, "−" before it). An arrival that wasn't logged is estimated, as for the velocity, and marked "~".

- **Span progress** (small, medium and large): the span, the stage the gantry is at and when that was first reported, with how long ago that is, to the nearest quarter hour; a donut with a
  slice for each stage of the cycle, filled once it's reached; a log of the stages before it, each at its first report (4 on
  the small, 5 on the medium, 9 on the large); and the latest post's views, hearts and comments, with the site's logo. A stage whose check-in said
  how far through it was has the app's completion donut beside it. The counts come from the site's servers when the widgets
  refresh (`src/lib/postStats.js`), so they appear after the first refresh.

It shows the `glance` in the check-in widget's props (`src/lib/glance.js`), copied to it whenever those change: from the app,
when that widget pushes, and when either of the two refreshes from main. A step that's picked but not pushed isn't in it.

### Titles

A note stores one title, the value after its time stamp. It's the date title ("Clayton Clipper construction update for
Thursday, Nov. 5, 2026") unless you write your own, on any update, even with others on its day. What it feeds:

| What                  | Where it comes from                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| The heading on a page | A status update's time stamp ("Nov 5, 2026 at 10:00 a.m."), never its title; a blog post's title   |
| The `?post=` address  | The title when the note is saved (`construction-update-for-thursday-nov-5-2026`, then `-2` and on) |
| The link preview      | The title, as written (Open Graph)                                                                 |

### Changing what's saved

The **Entries** page, reached by the link under the tabs, lists every update, blog post, addendum and position record,
newest first. (A position record is a `gantry-cycles.yaml` entry with no post at its time stamp, or a note with no summary.) Tap
one to edit or delete it. An edit or delete is an ordinary change: it's reviewed, waits in the list, becomes one commit,
and can be discarded until it's pushed.

- **Time stamps** are locked on updates and blog posts, because the site builds their comment thread's title and page
  anchor from them. To really move one, delete it and post it again. An addendum can still be moved: its comments are
  its parent's.
- **Addresses:** the site works out `?post=` addresses from titles, and a repeated title gets `-2` by age. An edit or
  delete that would change any note's address writes a `slug:` that keeps it.
- **The card:** deleting what the card shows moves `updated` back to the newest time left (a status update, an addendum
  or a position, not a blog post). Span and Hung don't change; use Check in for those.
- **Steps:** an entry's stage loads into the step picker. Deleting an entry takes its `gantry-cycles.yaml` record with it.
- **What stays behind:** a deleted post's comment thread stays on GitHub with nothing linking to it, and its address
  stops working. Photo files stay in the repo, whether a photo is removed or its post deleted, because the site's
  landing check doesn't let the Leash Log delete photos. For the same reason a published photo's file name can't be edited,
  so Replace on a published photo adds the new one under a new name, keeping the caption and its place in the post.

A **waiting change** can be reopened with Edit in the waiting list, or by tapping it under Entries. It opens in its
usual editor and keeps its place in the list, so its commit does too. The draft isn't saved: Cancel, or closing the app,
leaves the change as it was. Deletes have nothing to edit, only Discard.

### gantry-cycles.yaml: notes to self, gantry steps and the velocity

The Leash Log keeps its own records in `gantry-cycles.yaml` in molund/omc5, beside `status.yaml`. The site's pages don't read it (its
build reads only the velocity, for the card's chart). Entries are keyed by time stamps, like the notes, and each can
have the span it's about, the step of the gantry's cycle it reports (`docs/gantry-cycle.md` in molund/omc5) and a note
to self. A change writes both files in the same commit.

- **Notes to self.** Every entry can have one. Update (and a blog post) writes the new entry's, starting from the note
  of a position already at the same time stamp; Addendum edits its parent's; Check in writes one at its own time stamp.
  Empty text removes it.
- **Gantry step.** Every check-in, Update and Addendum, new or edited, reports a step: the picker is always on. It
  starts at the furthest step the rules find in what you write (`src/lib/stages.js`: "moved to span 38", "fully
  glued", "started moving its supports" and so on), or at the step already posted for the span when they find none
  (editing an entry that has no step, the one before it); drag it to change it. There's no way to leave it out. It
  can't go earlier than the furthest step already posted for the span, or than "hung" once the span is hung. A move
  logs "arrived at span" by itself, and marking a span hung logs "hung".
- **Stage completion.** Under the step's slider, a "Record stage completion" box turns on a second slider, 0 to 99 per
  cent, for how far through the step it was. Nothing is recorded unless it's ticked. It can only go forward from the last
  move on the same step (that entry's `progress:` in `gantry-cycles.yaml`); to go lower, edit the last move first. It's a
  plain record: the velocity doesn't use it, and the Velocity page's debug steps show it as a small donut with no number.
  The four pauses (arrived, hung, glued, hangers down: the ones with an hourglass) don't have one.
- **The work schedule** is `shift-schedule.yaml` in molund/omc5, written by hand: the Leash Log reads it and never writes
  it, and the site doesn't read it.
- **Irregular shutdowns.** Holidays, breakdowns and waits are added by hand under `irregular-shutdowns:` in
  `shift-schedule.yaml` (its comments have examples): a label, a type (`holiday`, `mechanical`, `waiting` or `weather`), a start,
  and an end or hours. A holiday extends the velocity's week by its hours, up to 24; the others count against the pace. A step
  reported during one is counted at its start. The Leash Log lists them on the Velocity page. A mistake in the list (a typo'd type, a holiday over 24 hours, two that overlap) fails the site's
  deploy and a phone push's landing, so nothing bad goes out. The rules are in [`docs/velocity-calculation.md`](docs/velocity-calculation.md).
- **No second shift.** Stretches with only the day shift or only the night shift working are added by hand under
  `no-second-shift:` in `shift-schedule.yaml`: which shift is `working` (`day` or `night`), a `start` date, the first day
  without the other one, and an `end` date, the last, left out while it's still going. The shift clock leaves the other shift
  out, so the stage shares aren't stretched; the lost shifts count against the pace. It's listed and checked the same way as
  the irregular shutdowns, and no two can overlap. The two lists it replaced (`night-shift-off:` and `day-shift-off:`) are still
  read.
- **Velocity.** The Velocity panel on Home shows spans per week: how far the gantry got in the week up to the step
  reported most recently, part-spans included, with the weekly shutdown (Saturday 3 p.m. to Sunday 8 p.m.) allowed for.
  Opened, it shows each stage's share of the cycle, how long the gantry has been on its span, and each step with the
  working time to the next, logged or estimated. Every push writes the figure and its values over the past 60 days to
  `gantry-cycles.yaml`, and a copy of the figure to `status.yaml`, with the spans ahead built by cranes on its `ahead:` line. The calculation is in `src/lib/velocity.js`; every assumption
  is in [`docs/velocity-calculation.md`](docs/velocity-calculation.md).

## How changes reach the site

### The Leash Log's copy and its waiting changes

- **The Leash Log's own copy of `status.yaml` and `gantry-cycles.yaml` is its database**, with `shift-schedule.yaml` read alongside. On the phone it's read from main on GitHub
  (the repo is public, so no token), checked every minute and kept for when the phone is offline. In the Claude app it's
  published with the artifact, and `copy.json` says which commit of main it came from.
- **Saving adds a change to a list on the device** (the phone's SQLite key-value store, or browser storage in the Claude
  app). Every screen shows the copy with the list applied. Drafts and photos are kept there too, until they're pushed.
- **Refresh from main** reads the copy again. Waiting changes stay on top of the new copy.
- Each change is applied with the same code wherever it's pushed from: `src/lib/changes.js` for `status.yaml` and
  `src/lib/deskChanges.js` for `gantry-cycles.yaml`. A change that no longer fits main (its update is gone, say) is skipped and
  stays waiting, marked.

### Pushing from the phone

Push asks for Face ID, then, through GitHub's API:

1. reads main's `status.yaml` and `gantry-cycles.yaml` at main's latest commit;
2. applies each waiting change to them, in order, and makes each its own commit with its photos and `gantry-cycles.yaml`, by
   "Mike Olund (iOS App)";
3. points the `desk` branch at the last commit.

The site's "Land Leash Log changes" workflow (`.github/workflows/desk.yml` in molund/omc5) then checks that the
commits only change `status.yaml` and `gantry-cycles.yaml` and add photos (JPEG, at most 1440 px wide, no metadata), formats and
builds the site, moves main up to them, and starts the deploy with a `desk-pushed` event. The Leash Log follows both runs:
"Landing on main", then "deploying" and "Live on the site". When the landing succeeds it drops the changes and reads
main again, and a new push can go while the site deploys. When either run fails it says so and links to the run; a
failed landing keeps the changes. It checks only while the Leash Log is on screen, and checks at once when it comes back.

**The token.** The phone pushes with Mike's fine-grained GitHub token: repository `molund/omc5` only, **Contents: read
and write** and **Actions: read-only**, nothing else (not Workflows), with an expiry date.

- Paste it under the gear (Settings). "Check and save" refuses a classic token, checks the token can see the repo and
  reads when it expires.
- It's kept in the iPhone's Keychain (expo-secure-store), on this device only (not in iCloud Keychain or backups), saved
  so that reading it needs Face ID. The Leash Log keeps only its last four characters and expiry date, to show, and warns a
  week before the token expires.
- "Let the widget push" keeps a second copy for the check-in widget, without Face ID (see "The check-in widget").
- Actions: read-only lets the Leash Log follow a push's runs with the token Face ID unlocked for it, kept in memory only
  until the push is done: every 5 seconds, under GitHub's limit of 5,000 requests an hour. Without it, the Leash Log follows
  the push without a token, every 15 seconds, under the limit of 60.
- The token can write any file in the repo apart from workflows. The workflow is what limits a push to `status.yaml`,
  `gantry-cycles.yaml` and photos, and a push to main with the token directly would skip it. If the phone is lost, revoke the
  token on GitHub.

### Pushing from the Claude app

The Leash Log can't reach GitHub from the Claude app. So Push saves `outbox.json` (the changes, in order) and the new photos
under `outbox/photos/` into the Leash Log's own artifact. Then it starts the "Answer the Leash Log" scheduled task
(`pushTrigger` in `desk.config.json`) through the Claude Code Remote connector (the artifact's `mcp` capability,
`fire_trigger` only; the Claude app asks the first time). That wakes the Claude Code session the task is bound to (the
"Admin tool push state" chat, which has both repositories), and the session follows
[`docs/push-session.md`](docs/push-session.md):

1. pulls main;
2. applies each change, in order, to main's `status.yaml` and `gantry-cycles.yaml` with `tools/apply-changes.mjs` (reading
   `shift-schedule.yaml` for the velocity);
3. runs Prettier and `npm run build`, then makes one commit per change, as Mike Olund (Claude app);
4. pushes;
5. republishes the Leash Log with main's new `status.yaml`, `gantry-cycles.yaml` and `shift-schedule.yaml`, `copy.json` (with `handled`: the request's id),
   `pushed.json` (the ids it committed) and `live.json` (below), and removes the outbox.

The Leash Log reloads with the new copy and drops the changes listed in `pushed.json`. Refresh from main saves a refresh
request the same way.

The artifact can't reach outside servers either, so the session also saves what the phone app fetches itself: every
post's comment count and hearts and views (comments.olund.ca) and the last 31 days' rain or snow (Open-Meteo), as
`live.json`, with `tools/fetch-live.mjs`. The artifact shows them as of the last push or refresh; the reload arrow reads
the file again. A source the session can't reach keeps its last figures.

- If the Leash Log can't save to itself (opened outside the Claude app, say), it offers the request as text to paste into a
  new Claude Code chat.
- If it saved the request but couldn't start the session, it says why, with "Start Claude Code again" and a line to
  paste into a new chat instead.

### Photos

Photos are resized on the device to at most 1440 px wide and saved as a JPEG at quality 85, with the metadata stripped
(location, camera, time). They wait with the changes, and a push adds them under
`public/images/sorry-im-a-shitty-photographer/` in molund/omc5.

### Format versions

The phone isn't always on the latest build, so `status.yaml` and `gantry-cycles.yaml` each carry a top-level `format: N`,
and each build knows the number it writes for each file (`WRITES` in `src/lib/format.js`, shown in Settings). A change
stamps the files it writes with this build's numbers, so the number says which format the file is in. A missing line
counts as 0.

- A build that finds a file on main in a higher format than it writes won't push. GitHub sync shows why and disables
  Push, the phone's push stops before committing, and the push session's `apply-changes.mjs` exits with `FORMAT`.
  Reading is never blocked.
- A file in the same format or an older one is pushed as usual, and moves up to this build's number.
- Bump a file's number, in the same commit, only for a change an older build would write wrong: a field it would
  drop (`gantry-cycles.yaml` is rewritten whole), a renamed one, a different shape. A change an older build still
  writes correctly leaves it alone.

## Development

```
npm install
npm test               # node --test test/*.test.mjs
npm run format:check   # Prettier, 120 characters wide (.prettierrc); npm run format to fix
```

Format every changed file with Prettier before committing. `test/fixtures/` holds verbatim copies of files from
molund/omc5 and is never formatted (see `.prettierignore`). The commit rules are in [`AGENTS.md`](AGENTS.md).

### On an iPhone

It's an Expo project (React Native on iOS). With Xcode installed and an iPhone in Developer Mode, plugged in:

```
npm run ios            # updates ios/, builds with Xcode and installs on the phone
```

Sign in with an Apple ID under Xcode's signing settings the first time; the signing team is in `app.json`. With a free
Apple ID the app has to be rebuilt every 7 days, and its provisioning profile expires with it: when a build fails with
"No profiles for 'ca.olund.statusdesk' were found", run `npm run sign` once (it builds with Xcode allowed to make a new
profile), then build again. The iOS bundle can be checked without a phone with
`npx expo export --platform ios`.

`ios/` is generated, and both `npm run ios` and `npm run release` bring it up to date with `app.json` before they build. After a
change to the packages, run `npm install` first.

### The Claude app artifact

```
node scripts/build.mjs --status path/to/status.yaml --commit <sha>
```

`gantry-cycles.yaml` and `shift-schedule.yaml` are copied from beside `status.yaml`. Then publish `dist/index.html` as the
artifact page, with `app.js`, `status.yaml`, `gantry-cycles.yaml`, `shift-schedule.yaml`, `copy.json` and
`tools/apply-changes.mjs` beside it, and the source under `source/`. `live.json` comes from the push session (keep the
artifact's). Its
capabilities:

| Capability | What for                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------ |
| `artifact` | the Leash Log saves its outbox into itself                                                 |
| `mcp`      | `{servers: [{server: "Claude Code Remote", tools: ["fire_trigger"]}]}`: starts the session |

### Platform files

Each platform need has one file per platform, in `src/platform/` and for a few components (`Icon`, `Sparkline`, `RichInput`, `KeyboardBar`). The app
imports it without an extension: the web build (esbuild) picks `.web.js` and Expo's Metro picks `.native.js`. The two
files of a pair have the same shape.

### Names in the app and in the code

What the app calls something can differ from its name in the code and the files. That's allowed, as long as it's listed
here. Look here before renaming anything, and add a row when a new difference appears.

| In the app      | In the code and the files                                                                                    | Why the difference                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| **Addendum**    | `followup`: change kinds (`followup`, `followup-edit`), `FollowUpScreen`, `followUps`; the `follow-up:` key  | the site and status.yaml say follow-up; the app says Addendum so it reads differently from Update      |
| **Notes**       | `NoteToSelf`, `noteToSelf`; gantry-cycles.yaml's `note:` key                                                 | the code's name is from when it was a note to self; so was the key, when it lived in status.yaml       |
| **GitHub sync** | `Outbox`                                                                                                     | the panel is the Leash Log's copy of main, its waiting changes and the push; the code's name is older  |
| **Leash Log**   | `desk` in names: `useDesk`, `desk.js`, `deskFile.js`, `Desk`, the `desk-edit` change kind, the `desk` branch | the app was called Status Desk; its storage keys and bundle id keep that name so nothing saved is lost |

The wording the Leash Log writes for you follows the app: the suggested commit messages say "addendum", while the files they
change still have `follow-up:`. Storage keys from before Home (`mode`, `blog`, `draft.edit`) are no longer read.

## Code layout

Each file starts with a comment saying what it's for.

| Path                       | What it is                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `index.js`, `index.web.js` | the entries: Expo's on iOS, react-native-web's in the Claude app                                                      |
| `desk.config.json`         | the artifact's URL, the repo and the push session's scheduled task                                                    |
| `src/App.js`               | the tabs, the review and the outbox                                                                                   |
| `src/screens/`             | one per tab and page                                                                                                  |
| `src/components/`          | the pieces the screens share                                                                                          |
| `src/lib/`                 | the files, the changes and the rules: plain JavaScript, no React, shared by the app, both kinds of push and the tests |
| `src/state/desk.js`        | the Leash Log's copy, the waiting changes, drafts and photos                                                          |
| `src/services/`            | pushing (from the phone and from the Claude app)                                                                      |
| `src/platform/`            | one file per platform (see Platform files above)                                                                      |
| `src/widget/CheckIn.js`    | the check-in widget's layout, run by iOS apart from the app; its rules are in `src/lib/checkInWidget.js`              |
| `src/theme/`               | the site's colours for twrnc                                                                                          |
| `tools/apply-changes.mjs`  | the push session's CLI                                                                                                |
| `scripts/`, `web/`         | the artifact's build and its page                                                                                     |
| `test/`                    | `node --test` suites; `fixtures/` holds verbatim copies from molund/omc5                                              |
| `docs/push-session.md`     | what the push session does with a request                                                                             |
