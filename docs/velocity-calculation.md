# Velocity

How the Leash Log works out the Clayton Clipper's velocity (`velocity.js`), and every assumption it makes. Most of these
are constants at the top of `velocity.js`; if the job changes, that's where to change them.

## What it calculates

- **Spans per week**: how far the gantry got in **the 168 hours (a week) up to the step reported most recently** (the last
  step logged in `gantry-cycles.yaml`, `WEEK_HOURS`), in spans, counting the part-spans at each end. So it moves with every step,
  not only at each arrival. A statutory holiday in the week extends it (see Irregular shutdowns below). The figure is
  that distance as it is, the end's place less the start's, with nothing scaled: hours only decide where the week starts.
  - The end is that step's place in its span's cycle: span 38's "moving supports started", 83% through its cycle, is
    38.83.
  - The start, a week earlier, is read off between the steps logged either side of that moment, on the shift clock, the
    way an estimated step is.
  - On a double girder span (31, 43 to 47 and 52 to 54, `DOUBLE_GIRDER` in `doubleGirder.js`) the gantry has no segments to
    build and only its arrival is logged. For the distance, that arrival counts as far as "hangers down" (`distanceAt`): span
    44's arrival, with hangers down 80% through the cycle, is 44.80. The estimated steps and the steps table still show it as an arrival, and the stage shares leave it out (see Which data counts).
- **Each stage's share of the cycle**: how the cycle splits between the steps logged in `gantry-cycles.yaml`.
- **Estimated stages**: a stage or arrival that wasn't logged, read off from the steps that were.

Spans per week is written on every push, to two decimals, each change its own commit, in two places:

- **`gantry-cycles.yaml`**, above `entries:` (`setDeskVelocity` in `changes.js`): `spans-per-week`, and under it
  `calculated-chart-data`, the figure at each step of **the past 60 days** (`HISTORY_HOURS`, counted back from the latest
  step), newest first. Its first point is `spans-per-week` itself, at the latest step's time; the chart doesn't draw it twice.
  (It was `spans-per-week-previous` before, the earlier values only, each with the span and stage of its step; nothing read
  those two, so they're gone. Both forms are read, and the file takes the new one on the next push.)

  ```yaml
  spans-per-week: 2.83
  calculated-chart-data:
    - 2026-11-08T10:00-07:00: 2.83
    - 2026-11-06T22:00-07:00: 2.81
  ```

- **`gantry-cycles.yaml`**, above `entries:`, `estimated-arrival:`: when the gantry got to the span it's on, while no arrival is
  logged for it (`setEstimatedArrival`). Trackside shows it as "about". Once one is logged, the line goes.

- **`status.yaml`**, after `hung:`, a copy of `spans-per-week` alone (`setVelocity`): the figure the site's card shows. Its
  `ahead:` line, the spans past the gantry built by cranes (`CRANE_BUILT` in `card.js`), is rewritten for the span on
  every push too (`setAhead`), when the file has one.

- **Recalculated, not remembered.** On every push the list is worked out again from `gantry-cycles.yaml`'s entries
  (`velocityHistory`): the velocity at each earlier step, from the steps logged by then. So it backfills itself, a step
  logged late lands where its time stamp puts it, and values more than 60 days before the latest step are pruned (96 hours
  until Dec. 7, 2026).
- **The chart.** The site's build (`src/lib/velocityChart.js` and `trackside/prerender.js` in molund/omc5) reads
  `gantry-cycles.yaml`'s velocity and draws `velocity.svg` for the progress card, in place of an arrow: the last 96 hours of
  `calculated-chart-data`, spaced by time, the y axis zoomed to their range (a tenth more each side),
  no labels, green when the last is above the first, red below, grey the same. The Leash Log's card preview draws the same
  (`chartFor` in `card.js`, trimmed to 96 hours by `velocityPoints`). Trackside's velocity chart (`trackside/velocityData.js`
  in molund/omc5) draws all 60 days, with axis labels.
- **The arrow** on the Leash Log's own velocity panel compares the figure with the newest earlier value; equal, no arrow.
- **Earlier forms.** On Nov. 7, 2026 the earlier values were in `status.yaml`: as a list (for 96 hours, then for the
  current span and the one before it), as a single value, with underscored keys (`spans_per_week` and so on), and with
  days per span too. The next push leaves `status.yaml` with just the copy.

## The site's tooltip is simplified on purpose

The site's progress card shows spans per week, and its tooltip says: "Approximate. Based on 2-3 site visits per day during
the 168 hours preceding the last check-in. Significant figures are for entertainment purposes only." That's simplified,
intentionally, so it reads easily. What the calculation actually does:

- **It's based on the earliest observed stage entry it uses, not on a clean 168-hour window.** The start of the week is
  read off between the steps logged either side of it, so the earliest step the calculation draws on is the last one
  logged before the week began. That can be hours or days before it, so the data behind the figure can reach back well
  beyond 168 hours.
- **The week ends at the last step logged, not the last check-in.** A check-in that logs no step (an update, follow-up or
  position record without a gantry step) doesn't move the end, so the most recent check-in may not contribute to the
  velocity at all.
- "2-3 site visits per day" describes how often steps tend to be logged; the calculation doesn't assume it.

The tooltip's text is in the site's `src/ProgressCard.svelte` (molund/omc5); change it there if the calculation changes
enough that the simplification stops being fair.

## Time

- **BC time is UTC−7 all year.** Every time stamp in `status.yaml` and `gantry-cycles.yaml` is read as UTC−7. There's no switch to
  standard time.
- A "working day" is 24 working hours, not one shift.

## Shifts

- **Day shift: 7 a.m. to 5 p.m.** (Saturday: 7 a.m. to 3 p.m.)
- **Night shift: 8 p.m. to 6 a.m.** the next morning.
- **No work in the gaps**: 5 p.m. to 8 p.m. and 6 a.m. to 7 a.m.
- Every day has both shifts, except Saturday (no night shift) and Sunday (no day shift). See the shutdown below.
- Shift times are used for the stage shares and the estimated arrivals only (`shiftHours`, `afterShiftHours`): time
  between shifts counts as no time at all.

## shift-schedule.yaml

The work schedule, in molund/omc5 beside `status.yaml` and `gantry-cycles.yaml` (`lib/scheduleFile.js`). It's written by hand:
the Leash Log reads it for the velocity and never writes it, and the site doesn't read it. It holds the nights off and the
irregular shutdowns, below. `scripts/check-shutdowns.mjs` checks it before the site deploys. With no file, there are none of
either.

## No second shift

Stretches with only one shift working: the day shift, or, like the crossing of Highway 15 in early December 2026, the night
shift. They're added by hand, under `no-second-shift:` in `shift-schedule.yaml` (`lib/nightsOff.js`), beside the irregular
shutdowns.

```yaml
no-second-shift:
  - working: day
    start: 2026-12-13
    end: 2027-01-05
  - working: night
    start: 2026-12-01
    end: 2026-12-12
```

- **Each has** which shift is `working` (`day` or `night`), a `start` and maybe an `end`, both dates, not time stamps: a shift
  is either worked or it isn't. `start` is the first day without the other shift (the night shift from 8 p.m. that day, or the
  day shift from 7 a.m.) and `end` the last, so both count. With no `end` it's open, still going: add one when the second
  shift comes back.
- **Only the shift clock changes.** The other shift's hours are left out of the shift hours (`shiftHours`,
  `afterShiftHours`), so the stage shares and the estimated steps aren't stretched by hours nobody worked. The working shift
  carries on, so an open stretch doesn't stop the clock the way an open shutdown does.
- **The lost shifts count against the pace.** Working time doesn't change, so a week with one shift shows as a slower
  velocity, the way a breakdown does. The velocity's start can still move, since it's read off between steps using the shift
  hours and the stage shares.
- A step reported during the shift that's off isn't moved: it happened by then, and the shift clock already puts no time there.
- **Mistakes.** No start, a start or end that isn't a date (a time stamp included), an end before the start, or no `working`
  or one that isn't `day` or `night` is an error, and that stretch is left out. An unknown field (`label:`) or two stretches
  that overlap, whichever shift is working, is a warning. The key twice, or a line that can't be read, is an error.
  `scripts/check-shutdowns.mjs` checks these along with the irregular shutdowns, so any of them fails the site's deploy.
- **The Velocity page** lists them as nights off and days off, and puts a dashed box among the steps where the shift went off.
- **The old lists.** Each kind had its own list, `night-shift-off:` (the day shift working) and `day-shift-off:` (the night
  shift working), without `working`. They're still read and checked, beside this one.

## The weekly shutdown

- **3 p.m. Saturday to 8 p.m. Sunday**, 29 hours, every week (`SHUTDOWN_START`, `SHUTDOWN_HOURS`). The site works 24/6.
- On the shift clock this is Saturday's night shift and Sunday's day shift. The Sunday night shift (from 8 p.m.) runs.
- Cycle lengths and the velocity use working time (`workingHours`): every hour counts except the shutdown, including
  the gaps between shifts and any overtime (a step logged in a shutdown's evening moves its start to that step).
- Days off that aren't weekly are irregular shutdowns (below). A breakdown or a wait counts as working time, because it
  slowed the gantry; a statutory holiday doesn't.
- **Seen Nov. 7, 2026, not yet in the code:** the Friday night shift is pretty much nonexistent. There was a little
  activity early Friday evening, the hangers being lowered, which doesn't need a big crew; it may have just been the day
  shift working overtime. The day shift works six days a week and the night shift only five (Sunday to Thursday nights),
  so the working week is uneven, which is why the velocity is given only per week (spans per week), not as days per
  span.

## Irregular shutdowns

Stretches with no gantry work that the weekly shutdown doesn't cover. They're added by hand, under `irregular-shutdowns:` in
`shift-schedule.yaml` (`lib/shutdowns.js`; the file's comments have examples to uncomment).

```yaml
irregular-shutdowns:
  - label: Remembrance Day
    type: holiday
    start: 2026-11-11T06:00-07:00
    hours: 14
```

- **Each has** a label, a type, a `start`, and an `end` or `hours` (the length; either one, whichever saves the arithmetic). With
  neither it's open, still going: add one when work starts again. It's the real stretch, so if the crews worked into it,
  shorten it. Nothing is trimmed from the steps logged, because a step records when something was seen, not when it
  happened.
- **The type decides what it means** (`TYPES` in `shutdowns.js`):

  | Type         | Icon        | Meaning                                                                          |
  | ------------ | ----------- | -------------------------------------------------------------------------------- |
  | `holiday`    | palm tree   | Excused: the week is extended by its hours, up to 24 each (`HOLIDAY_CAP_HOURS`). |
  | `mechanical` | wrench      | Counts against the pace.                                                         |
  | `waiting`    | hourglass   | Counts against the pace (waiting on work ahead to finish).                       |
  | `weather`    | storm cloud | Counts against the pace.                                                         |
  | any other    | none        | Counts against the pace, so a typo can't quietly change the velocity.            |

  A holiday is excused for 24 hours at most. Christmas and Boxing Day are the only consecutive holidays in Canada: list them
  as two entries, one for each day, not one of 48 hours.

- **A step reported during a shutdown is counted at its start**, whatever the type: there's no gantry work in one, so the
  step happened before it. Remembrance Day from 6 a.m.: the "hung" reported at 8:45 a.m. is counted at 6 a.m. The step
  keeps its time stamp in the file, and the Velocity page shows "(reported 8:45am)". (A step in the weekly shutdown's
  evening works the other way: it's overtime, and moves that shutdown's start later.)
- **A holiday extends the week.** The week reaches back 168 hours that aren't an excused holiday: a holiday inside it moves the
  start back by its hours, up to 24, and the pace is the distance covered in that longer week. Hours already in the weekly
  shutdown don't extend it, and a holiday that starts before the week brings the rest of itself in as the start moves back. So a
  holiday that begins where the week ends extends nothing until a step is logged after it.
- **The two clocks.** Every irregular shutdown leaves the shift clock, so a breakdown can't distort the stage shares or the
  estimated steps. Only a holiday leaves working time, so the stage that crosses one isn't inflated, and a breakdown or wait
  shows in the durations (in red, if it ran well over what's expected).
- **Mistakes.** An entry with no start, a start or end that isn't a time stamp, an end not after the start, hours of zero or
  less, or no type is left out of every calculation, and the Velocity page says why. These count but are flagged: an unknown
  type, an unknown field (`hour:` for `hours:`, which would leave a shutdown open), end and hours that disagree (the end is
  used), a holiday over 24 hours, and two shutdowns that overlap (each is flagged about the other; an open one overlaps
  everything after it).
- **The check.** `scripts/check-shutdowns.mjs` finds all of that, and a line it can't read (`- {label: x}`) or the key twice,
  and prints each as a GitHub annotation on its line. molund/omc5's `deploy.yml` and `desk.yml` run it before building, so any
  problem, **warnings included**, fails the run: nothing is deployed, a phone push doesn't land on main, and GitHub emails the
  failure. It's plain Node with no packages, run from a fresh clone of this repo, so there's one set of rules. (A crash in it
  fails the deploy too.)
- **The Velocity page** lists them all, with their icons, hours and what each did to the week (`shutdownEffects` in
  `velocity.js`), and puts each in a box among the steps, dashed like the weekly shutdown's, which has a calendar icon.

## Two clocks

The code keeps two clocks, and they don't agree on the gaps between shifts:

| Used for                         | Clock        | Counts                                                                                                                                  |
| -------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Cycle lengths, spans per week    | Working time | Every hour except the weekly shutdown and holidays (up to 24 h each)                                                                    |
| Stage shares, estimated arrivals | Shift hours  | Only the hours inside a day or night shift, none in an irregular shutdown, no night shift on a night off, and no day shift on a day off |

So the cycle lengths and spans per week include the shift-change gaps, and the shares don't.

## Stages

In cycle order (`stages.js`). Each stage runs until the next one starts; the last runs until the next span's arrival.

What's observed is a step: the moment something is seen to have happened, tagged in `gantry-cycles.yaml`. Each step
starts a stage, the stretch of work up to the next step, which the Velocity page names (`SHORT_LABELS` in
`VelocityPanel.js`):

|     | Step observed (Leash Log) | Tag in `gantry-cycles.yaml` | Stage it starts (Velocity page) | Runs until              | Length        |
| --- | ------------------------- | --------------------------- | ------------------------------- | ----------------------- | ------------- |
| 1   | Arrived at span           | `arrived at span`           | Cycle prep                      | Hanging started         | Set: 0.5 h    |
| 2   | Hanging started           | `hanging started`           | Hanging                         | All segments hung       | From the logs |
| 3   | All segments hung         | `hung`                      | Pre-gluing                      | Gluing started          | Set: 1 h      |
| 4   | Gluing started            | `gluing started`            | Gluing                          | Glued                   | From the logs |
| 5   | Glued                     | `glued`                     | Curing                          | Post-tensioning started | Set: 1 h      |
| 6   | Post-tensioning started   | `post-tensioning started`   | Post-tensioning                 | Cables down             | From the logs |
| 7   | Cables down               | `cables down`               | Hanger removal                  | Hangers down            | From the logs |
| 8   | Hangers down              | `hangers down`              | Pause before movement           | Moving supports started | Set: 1 h      |
| 9   | Moving supports started   | `supports started`          | Gantry movement                 | The next span's arrival | From the logs |

"Set" lengths are in shift hours, held near that length (see below); the others are fitted to the gaps logged.

## Hard-coded stage lengths

These short pauses are held near a set length in shift hours (`KNOWN_HOURS`). The Velocity page marks them with an hourglass. Hanger removal isn't one of them: how long it takes varies, so it's fitted from the logs like the rest:

| From              | To                      | Shift hours |
| ----------------- | ----------------------- | ----------- |
| Arrived at span   | Hanging started         | 0.5         |
| All segments hung | Gluing started          | 1           |
| Glued             | Post-tensioning started | 1           |
| Hangers down      | Moving supports started | 1           |

- Each is pulled toward its length as firmly as 10 logged gaps would pull it (`FIRM`). With only a few spans of data,
  they barely move.
- The other stages (hanging, gluing, post-tensioning, hanger removal and the supports move) come from the logged gaps. One that was
  never logged is pulled lightly (`LIGHT`, 0.05) toward the average, so it gets a share.
- With no gaps logged at all, every stage is assumed to take 4 shift hours: about a day and a half a cycle.

## Which data counts

- **Steps since Nov. 3, 2026** (`SHARES_SINCE`) for the shares. Older steps were filled in from old posts, before the Leash Log
  tagged steps.
- **The newest span and the three before it** for the shares. Older spans drop out as the gantry moves on. A step tagged
  with too high a span number moves this window.
- **No double girder spans** for the shares (31, 43 to 47 and 52 to 54): the gantry arrives at one with nothing left to
  build, the same as hangers down, and only crawls across. Their steps are left out, and so is any gap that runs across one,
  and the window above skips them (on span 48 it's 48, 42, 41 and 40).
- **The earliest time stamp** for each step on each span. A tag means "this had happened by then".
- Steps logged out of order (later in the cycle but earlier in time) are ignored for the shares, and don't take the
  gantry's progress backwards when the start of the velocity's week is read off.
- The velocity's week ends at the step logged last, by time stamp. With no step logged before its start (a week of data or
  less), there's no velocity yet.
- **All steps count** for the velocity's week, however old, not only those since `SHARES_SINCE`.

## Estimated arrivals and steps

- A missing arrival (or the velocity's stage, on a span where it wasn't logged) is placed between the nearest logged steps before and after it, in a straight line on the shift
  clock, using the stage shares to say how far through the cycle each step was.
- With no step on one side, there's no estimate, and that span's cycle isn't counted.
- Estimates are rounded to the quarter hour.
- Any other step that wasn't logged is estimated the same way, for the steps table in the velocity panel, where it's
  marked "(est.)". A step still to come (nothing logged after it) isn't estimated.
- They're worked out again every time, so an estimate can shift a little as new steps are logged.
