# The AI writing helper

How the Leash Log writes with AI: what each piece does, where it lives, why it's built the way it is, and what was tried
and dropped. Written after the feature was built (Nov. 12, 2026), for whoever works on it next.

## Two ways in

- **The sparkle** on a text field (or on the keyboard toolbar of a rich field) tidies that one field's text: one
  paragraph, Mike's voice kept, spelling and the style rules fixed, nothing added.
- **Write with AI** on the Update and Blog post pages is a chat (since Dec. 24, 2026). Mike sends his notes and photos,
  in any order and with no captions; the model looks at the photos, puts them in order, writes their captions and the
  whole post, and each reply shows as a preview of it. He keeps chatting ("shorter", "leave out photo 2") until it's
  right, and only **Use this post** fills in the editor and moves the post to Write it myself, for checking. The chat
  stays in the draft, so he can go back and use a later reply instead. It's the first option of the switch
  (**Write with AI | Write it myself**) and where a new or cleared post starts. (It was called Walk notes; the code still
  says `walk` and `WalkNotes`.)

## Two platforms

- **iPhone app** (`canKeepToken` is true in `src/platform/secrets.native.js`): both ways in send the prompt to a model
  on [OpenRouter](https://openrouter.ai) with Mike's key, and put the reply straight in.
- **Claude app** (the web build, `secrets.web.js`): no key and no outside requests, so the sparkle copies its prompt to
  paste into Claude, Copilot or Gemini. Write with AI says to use Write it myself there: its old copy-and-paste way was
  dropped with the chat.
- On the iPhone **without a key**, the sparkle falls back to copying, and Write with AI says to add a key in Settings.

## Files

| File                             | What it holds                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/writingPrompt.js`       | Both prompts: `writingPrompt` (sparkle) and `chatPrompt` (Write with AI), the shared style guide, the length curve (`walkTarget`) |
| `src/lib/walkReply.js`           | `parseWalkReply`: reads Write with AI's tagged reply, forgiving about what models do to it                                        |
| `src/lib/walkChat.js`            | The chat as saved in the draft, the conversation sent (photos and all), and a reply's post as the editor's blocks                 |
| `src/services/openrouter.js`     | `MODELS`, `DEFAULT_MODEL`, `modelOf`, `askModel`, `checkKey`, price helpers (`pricesFrom`, `priceText`)                           |
| `src/services/modelPrices.js`    | The day's prices from OpenRouter, cached on the phone like `weather.js`                                                           |
| `src/platform/secrets.native.js` | The OpenRouter key in the Keychain (`saveAIKey`, `readAIKey`, `removeAIKey`)                                                      |
| `src/state/desk.js`              | `aiKeyInfo` (last 4 characters, credit limit) and `aiModel` (the chosen default), persisted                                       |
| `src/components/WalkNotes.js`    | Write with AI: the switch, the chat, the previews, the photo picker, the split button, Stop, Use this post                        |
| `src/platform/photos.*.js`       | Each photo resized for the site, plus a 768-pixel copy (`aiUrl`) that Write with AI sends the model                               |
| `src/components/ui.js`           | `Field` (the sparkle, its Undo) and `SplitButton`                                                                                 |
| `src/components/RichScope.js`    | The keyboard toolbar's sparkle for rich fields (calls the same `copyPrompt`)                                                      |
| `src/screens/SettingsScreen.js`  | The OpenRouter panel (key, model picker) and the AI prompts panel (share as zip, clear)                                           |
| `src/lib/promptLog.js`           | Every prompt kept as test data, with the model, reply and cost when it was sent                                                   |

## The prompts

Both are plain text built in `writingPrompt.js`. Changing that file changes `PROMPT_VERSION` (the short hash of its last
commit, `scripts/promptVersion.cjs`), which each kept prompt records.

- **Sparkle** (`writingPrompt(writes, text, context, alone)`): "Tidy this up into {writes}", the voice and
  no-invention rules, the style guide, the rest of the post with `▶ HERE` where the text goes, then the text. `alone`
  asks for the paragraph by itself (what the iPhone sends and what's kept); without it, the prompt asks for it twice,
  readable and in a code block, for copying out of chat apps.
- **Write with AI** (`chatPrompt({ kind, standardTitle, notes, photoCount, post })`): the chat's system message. Every reply
  is the whole post: an optional `NOTE:` for Mike first, then `TITLE:` (or `TITLE: keep` for an update's standard date
  title), `SUMMARY:`, `PARAGRAPH:` and `PHOTO n:` lines, one item per line. The photos come labelled `Photo n:` in the
  order they were sent, and the model chooses where each goes and writes every caption from what it sees and the notes,
  without guessing names or numbers the notes don't give. Unlike the sparkle, it's an editor: it may rewrite freely, but
  never invent. The length rule counts everything Mike has written in the chat.
- **A post that already has text is edited, not written** (Dec. 24, 2026): the chat keeps the post as it was at its first
  message (`start`), and the prompt gives it in the replies' own format (`startPost`) with "change only what I ask for" in
  place of the length rule. Its photos are numbered first and keep their files. The model gets the pictures only of ones
  still on the phone; for ones on the site it goes by their captions. Edits made by hand after the chat starts aren't in
  it: Start over begins again from the post as it is.
- **The summary is the post's opening** (Nov. 25, 2026): its first paragraph, said outright like the opening of a story,
  not a teaser or a summary of the whole post. An update's is at most 150 characters (about 25 words), because the
  progress card shows it on its own and has to fit all of it; a blog post's can run a few sentences, since it isn't on
  the card. The paragraphs carry on from it and never repeat what it says.
- **Captions extend the story** (`CAPTION_JOB`, Dec. 20, 2026), in both prompts: a caption adds something the body doesn't
  say. It isn't for accessibility and doesn't describe the picture. Nothing is said twice, in either direction, to keep the
  whole post concise: Write with AI checks each caption against the body, and the sparkle cuts from its field what the rest
  of the post already says. The word target still leaves captions out, so they can carry a detail that doesn't fit the body.
  Captions are optional (the editor has allowed empty ones since Dec. 8): with nothing to add, Write with AI leaves one empty.
- **Length slides with the notes** (`walkTarget`): 200 × (1 − e^(−words ÷ 225)), to the nearest 5, at most 120. So 80
  words of notes → about 60, 120 → 85, 160 → 100, 200 or more → 120. Notes of 30 words or less (`SHORT_NOTES`) get
  different wording: keep everything and just tidy it; the "interesting / boring" paragraph is left out. Haiku hits the
  targets within about 5 words. Short notes used to come back longer than written (26 words became 63), because the
  summary and paragraph repeated each other; the summary rule above now tells the paragraphs not to.
- **Style guide** (`STYLE_GUIDE`), shared by both: span numbers lowercase, girders vs spans, "SkyTrain", "176 St" with no
  "th", official station names, "a.m." and "p.m.". A slash is a support only for consecutive numbers ("70/71"); with
  105 or more it's progress: "span 39/105" means span 39 of 105. That rule was added after Haiku called "39/105" the
  support where spans 39 and 105 meet.
- **Gantry names**, also in `STYLE_GUIDE`: never "the Clipper"; to shorten "Clayton Clipper", say "the gantry". Added
  Nov. 14, 2026, 12 minutes after a Write with AI reply called it "the Clipper" twice. Since Nov. 25, "the" goes with
  the name whenever it's the gantry itself, titles included ("The Clayton Clipper finishes hanging span 35"), and not
  when the name describes something else ("Clayton Clipper span 50").

## Asking a model

`askModel({ key, model, prompt, signal })` in `openrouter.js`:

- One user message, `max_tokens: 8000`, `usage: { include: true }`. Returns `{ text, cost }`, cost in dollars.
- The budget is high on purpose: reasoning models count their thinking against it, and with 4,000 some (GLM 5.3 Flash,
  the Qwen Flash models) thought until they ran out and wrote nothing.
- **No reasoning effort is sent**, so each model thinks as much as its own default. See "Reasoning effort" below.
- Errors are `OpenRouterError`s with plain words and a `code`: `offline`, `rejected` (401/403), `no_credit` (402),
  `failed`, `empty` (no text; "ran out of room thinking" when `finish_reason` is `length`; carries its `cost`, since the
  thinking is still charged), `stopped`.
- `signal` cancels it. Write with AI's split button turns its arrow into **Stop** while it runs, and leaving the screen
  aborts too. The sparkle itself becomes a stop icon while it runs (on the field and on the keyboard toolbar). A
  stopped request shows no error and leaves the text as it was.

Write with AI previews each reply with `parseWalkReply` (with `leaveOut`, since Mike can ask for a photo to be left
out). A reply it can't read shows as plain text with what's wrong, and has no **Use this post**; only the latest reply
has one. Using it names each new photo from its caption (`postBlocks`), and asks first when the post already has text.

**Photos and cost:** the model needs the photos again with every message, since it keeps nothing between requests. It gets
the 768-pixel copy made when the photo was picked (photos made before Dec. 24 send the full one). Only models with
`sees: true` in `MODELS` are offered; MiniMax M3.1 Flash isn't, as it isn't known to read photos. The kept prompts hold
the chat as text, with the photos only as their numbers.

The sparkle turns any line breaks in the reply into spaces, puts it in the field and shows **Undo** under it. Typing in
the field drops Undo, so it can't throw away newer typing.

## Models

`MODELS` in `openrouter.js`, in the order Settings and the split button list them:

| Model              | Price per million tokens, in / out | Role                                                                                 |
| ------------------ | ---------------------------------- | ------------------------------------------------------------------------------------ |
| Claude Haiku 5.5   | $0.10 / $0.50                      | **Default** (`DEFAULT_MODEL`): fastest and steadiest, closest to Mike's voice        |
| Claude Sonnet 5.6  | $2.00 / $10.00                     | Premium retry: replaced Claude Sonnet 5.5, not tested itself (see below)             |
| GPT-6 Luna         | $0.10 / $0.50                      | Cheapest in practice (thinks least); sometimes cuts too much, misses "th" on streets |
| GPT-6.2 Sol        | $2.00 / $10.00                     | Premium retry: replaced GPT-6.1 Sol, not tested itself (see below)                   |
| MiniMax M3.1 Flash | $0.15 / $0.60                      | Quick on tidy-ups, variable on Walk notes (5 to 27 s)                                |

- **GPT-6.2 Sol** took GPT-6.1 Sol's place on Dec. 24, 2026, at the same price. The tests, costs and real use below are
  6.1's, which had good judgment, was best at the style rules and cost half as much as Sonnet. `currentModel` turns a
  saved choice of 6.1 into 6.2.
- **Claude Sonnet 5.6** took Claude Sonnet 5.5's place the same day, also at the same price and with a saved choice carried
  over. The tests and costs below are 5.5's, which had the best hooks and headlines but could run long.
- Settings picks the default (`desk.aiModel`). The split button's main part writes with it; its menu writes once with
  any other model without changing the default.
- `modelOf(id)` falls back to the default when a saved choice is no longer in `MODELS`. Settings then shows none ticked.
- Real costs per Walk notes post, from the tests: Luna ~$0.0006, Haiku ~$0.0013, MiniMax ~$0.0016, Sol ~$0.009, Sonnet
  ~$0.018. A tidy-up is about a quarter of that. Thinking is most of every bill.
- Settings and the split button show each model as cents a Write with AI post, as a range ("0.1–0.2¢ a post",
  `priceText`): its rates times `PROMPT_TOKENS` (1,000–1,700) in and its `tokens` (the 10th to 90th percentile of its reply
  plus thinking in the tests) out. A model added later needs its own `tokens`, from a test run.
- The rates come from `modelPrices.js`: OpenRouter's public `/api/v1/models` list, fetched at most once a day when
  Settings or Write with AI opens, and kept on the phone (`model-rates`). The `rates` in `MODELS` show until then. A
  model OpenRouter stops listing shows "No longer on OpenRouter".

### Tried and dropped

All tested on the kept prompts and on prompts built from molund/omc5's `status.yaml` (published posts, deliberately
roughened: "Skytrain", "Span 36", "176th St", "AM", missing apostrophes, a typo).

- **Kimi K3** ($16 per million out, reasoning) and **Claude Sonnet 4.6** ($3 / $15): too expensive for a default.
- **Gemini 3.8 Flash**: dropped for price. **Gemini 2.5 Flash Lite**: made things up (named the extension after "the
  fellow who used to run the transit authority").
- **Ling 3.0 Flash**: barely edited; left "my pictured" and "AM". Text only.
- **Qwen3.7 Flash**, **Qwen3.8 Flash**, **GLM 5.3 Flash**: mostly thought until they ran out of tokens and wrote nothing,
  and were the slowest (median 55 to 81 s on Walk notes). With low effort Qwen3.7 made things up; GLM refuses to turn
  thinking off.
- **DeepSeek V4.1 Flash 1017**: slowest and costliest of the cheap ones (~4,600 thinking tokens a post).
- **MiMo-V2.6-Flash**: unpredictable. With no effort it answered in 1 s once and thought 1,300 tokens another time;
  asking for low effort made it take 32 s.
- **Claude Opus 5.5** ($4 / $20) was not tested: about 5 cents a post.

Every model passed the tidy-ups; Write with AI is what separates them.

### Reasoning effort

OpenRouter takes `reasoning: { effort }` (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`; roughly 0, 10,
20, 50, 80 and 95% of `max_tokens` for thinking) or an exact `reasoning: { max_tokens }`. Tested on the 4 kept prompts:

- Higher effort never improved anything. Haiku at `high` cost 65% more, was slower and merged two paragraphs.
- Haiku follows it exactly: `low` was about 20% cheaper with the same quality. Not worth the complexity yet.
- Luna already thinks little; only `high` changed it (doubling cost and time).
- MiniMax got about twice as fast with any setting but made up content twice.
- So nothing is sent. If it's ever added, it belongs in `askModel`, per model.

## Real use

From the kept prompts, Nov. 12 to 23, 2026:

- Mike's default in Settings is **GPT-6.1 Sol**, and every request in that time went to it. `DEFAULT_MODEL` is still
  Haiku, for a fresh install.
- 45 requests: 9 Write with AI and 36 sparkle tidy-ups, 14.5¢ in all. A Write with AI post came to about 0.7¢ (0.42¢ to
  0.93¢).
- Of the 7 Write with AI drafts that became posts, 3 went out as written, 3 with light edits and 1 rewritten by hand
  (Nov. 19, where the reply merged two different supports into one). The other 2 runs asked for help with wording, not a
  post. The light edits were mostly facts dictated wrong and style rules added later. This compares each reply with
  `status.yaml` as of Nov. 25, so edits made after publishing count too.
- The OpenRouter balance used by Nov. 25: 56¢ of $5, mostly on the Nov. 12 tests.

## The key

- Pasted in Settings → OpenRouter. **Check and save** calls `checkKey`: it must start `sk-or-`, then
  `GET /api/v1/key` must accept it. That reply's `limit` and `limit_remaining` are shown as the credit left.
- Kept in the iPhone's Keychain, this device only, **without** Face ID (unlike the GitHub token, which asks every push):
  a writing request isn't worth a Face ID prompt. A credit limit on the key, set on OpenRouter, is what caps spending;
  Settings warns when the key has none.
- Only `aiKeyInfo` (last four characters, limit, when checked) is in the Leash Log's storage. The key is only ever
  sent to openrouter.ai.

## The kept prompts

Settings → **AI prompts** (it was "Sparkle prompts"): every prompt the sparkle or Write with AI sends or copies, shared
as `ai-prompts-<date>.zip`, a `.txt` (the prompt, asking for the reply alone) and a `.json` for each, named by time.

- The `.json` has the inputs (`field`, `writes`, `text`, `context`, `version`) and, for a prompt sent to a model,
  `model`, `reply` (exactly as it came back) and `cost`, or `error` (with `cost` when an empty reply was charged).
- `logPrompt` returns the entry's id; `notePrompt(id, outcome)` adds the reply afterwards.
- A prompt sent to a model is always kept, so two models on the same prompt are two entries. A copied prompt identical
  to the last one kept is skipped.
- Write with AI's entries said `field: "Walk notes"` until the chat (Dec. 24, 2026), and `"Write with AI"` since: the
  prompt is now the whole chat as text.
- Entries from before Nov. 12, 2026 (evening) have no model, reply or cost.

## Testing models

The model tests were throwaway Node scripts, not in the repo. To repeat one:

- Build prompts with the app's own `writingPrompt` / `chatPrompt` (both import cleanly into Node) from the kept prompts
  zip or from `status.yaml`, and send them with `askModel` or a plain `fetch` to `/api/v1/chat/completions` with
  `usage: { include: true }`, which reports each call's `cost`.
- Check automatically for what a model left unfixed (the roughening above), numbers or links it added, line breaks in a
  tidy-up, `parseWalkReply` problems and word counts. Then read the Walk notes replies: that's where quality differs.
- Cap the spend in the script. A full run (14 prompts × 4 budget models) costs about 10 cents; premium models about 20
  times as much per call.
- Run each case more than once before deciding on speed: OpenRouter routes to different hosts, and a single run can be
  off by 20 times (MiMo: 1 s, then 32 s).
- For something sturdier, [promptfoo](https://www.promptfoo.dev) can use OpenRouter as its provider, with these checks as
  assertions and a stronger model grading voice and invention.

## Not done yet

- In use on the iPhone since Nov. 14, 2026 (Write with AI and the sparkle, 45 requests by Nov. 23). Not deliberately
  checked there yet: the split button's inline menu, Stop, the sparkle's Undo and the price refresh.
- The chat hasn't been used on the iPhone yet (built Dec. 24, 2026): picking several photos at once, the 768-pixel
  copies and the previews were only checked by the tests and a web build.
- The Claude app could run Write with AI by asking Claude itself (its `sample` capability); it has none for now.
- Short notes could ask for a summary alone, so they don't grow. The summary rule (no repeating it in the paragraphs)
  may already cover most of this; not checked yet.
