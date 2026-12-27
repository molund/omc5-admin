// A change is one edit to status.yaml (and gantry-cycles.yaml, through lib/deskChanges.js), and one commit. The Leash Log keeps a list of
// them on top of its copy of the files, and the push applies the same list, with this same code (tools/apply-changes.mjs
// and services/github.js), to whatever is on main by then, so anything committed in the meantime is kept.
//
//   { id, kind: "move",          time, span, complete, noteToSelf?, stage, cardText?, cardTextUntil? }
//   { id, kind: "update",        time, span, complete, title, blocks, comments?, retitle? }
//       retitle: [{ key, title, slug }] is only on older waiting changes: the Leash Log no longer asks to retitle another update
//   { id, kind: "followup",      noteKey, time, blocks, gantry: { span, complete } | null, cardText? }
//   { id, kind: "followup-edit", noteKey, fuKey, time, blocks }
//   { id, kind: "blog",          date, title, blocks, comments? }
//   { id, kind: "note-edit",     noteKey, title, blocks, comments? }   the note's own text; its time stamp is locked (comments follow it)
//   { id, kind: "note-delete",   noteKey }                  the note and its follow-ups
//   { id, kind: "followup-delete", noteKey, fuKey }
//   { id, kind: "desk-edit",     key, stage, noteToSelf }   a record in gantry-cycles.yaml with no post: only gantry-cycles.yaml changes
//   { id, kind: "desk-delete",   key }                      the same, gone; the gantry's span and hung stay
//   { id, kind: "card-text",     text, until }             the progress card's text on its own; "" takes it away
//   { id, kind: "card-edit",     key, time, span, complete, cardText, cardTextUntil, stage, progress, noteToSelf }
//       Edit card: the card's own lines in status.yaml (span, hung, its text and last day; card-text-from stays) and the
//       newest record in gantry-cycles.yaml (`key`, null when there's none), moved to `time`. A post or addendum at that
//       time stamp moves with it (moveStamp), and so does `updated` when it's the card's
//   { id, kind: "comments",      settings: [{ noteKey, comments?, featured? }] }   several notes' Trackside settings at once
//       (Trackside page): each with its new comments setting, whether it's featured, or both
//
// update, blog and follow-up changes can carry  memo: { noteKey, text }  the note to self of one entry: the new note, or the
// parent of a follow-up. One per entry; "" removes it. Notes to self and the stage are written to gantry-cycles.yaml, not here.
//
// comments: "on" | "off" | "readonly", the note's `comments:` line (none when on); left out of a note-edit, the line stays as
// it is. A new note is on or off; read-only is for an edit.
//
// featured: whether /trackside/'s scroll shows the note once it's older than the newest 10 (which are always shown); not
// featured leaves it on its page of updates only. An update isn't featured unless it has `featured: true`, a blog post is
// unless it has `featured: false`; the line is written only where it differs from that. Only the Trackside page sets it.
//
// The progress card's text is status.yaml's `card-text:` (setCardText): an update that moves the card's time stamp writes
// its summary there, until the end of its day, from its update, and so does an addendum with cardText: true (off unless
// Mike turns it on); a position writes its own words (cardText,
// until cardTextUntil, a BC date), or none, which takes the card text away. A position starts with the card's text while it
// still shows, and one that keeps it unchanged keeps the update it came from. An edit to the summary the card shows, of
// the update it came from or its addendum, carries over (followSummary); card text written by hand stays. Blog posts,
// other edits and deletes leave it; a card-text change edits it on its own, keeping the update it came from.
//
// blocks: [{ type: "summary", text }, { type: "text", text }, { type: "photo", file, caption, photoId }, …], the summary
// always first.

import { cleanText } from "./cleanText.js";
import { parseStatus, headerOf } from "./statusFile.js";
import { compareKeys, clock, shortDate, longDate, dayOf } from "./time.js";
import { dateTitle, slugsOf } from "./titles.js";
import { stageOf } from "./stages.js";
import { figuresFor } from "./card.js";

const DATE_TITLE = /^Clayton Clipper construction update for /;
/** "Nov. 4", for commit messages */
const monthDay = (key) =>
  longDate(key)
    .replace(/^\w+, /, "")
    .replace(/, \d{4}$/, "");
/** How a commit message names a note. */
const nameOf = (key, title) =>
  !title
    ? `the ${monthDay(key)} update`
    : DATE_TITLE.test(title)
      ? `the ${monthDay(key)} construction update`
      : `"${title}"`;

export class Conflict extends Error {}

/** One line of text as a double-quoted YAML scalar (the file's style), on one line. */
const q = (s) => JSON.stringify(cleanText(s).replace(/\s+/g, " ").trim());

/** The summary that will be written. */
const summaryOf = (blocks) => cleanBlocks(blocks)[0]?.text ?? "";

/** The blocks that will be written: no empty paragraphs, no photo without a file. */
export function cleanBlocks(blocks) {
  return blocks.filter((b) => (b.type === "photo" ? b.file : b.type === "summary" || b.text.trim()));
}

/**
 * A note's or follow-up's fields as lines. A photo right after the summary is its `photo:`; everything after that goes
 * under `block:`.
 * @param {object[]} blocks
 * @param {number} n How far in the fields go (4 for a note, 10 for a follow-up).
 * @param {string[]} [extra] Lines that go straight after the summary (`post: true`).
 */
function fieldLines(blocks, n, extra = []) {
  const sp = (k) => " ".repeat(k);
  const [summary, ...rest] = cleanBlocks(blocks);
  const out = [`${sp(n)}summary: ${q(summary?.text ?? "")}`, ...extra];
  let i = 0;
  if (rest[0]?.type === "photo") {
    out.push(`${sp(n)}photo:`, `${sp(n + 2)}file: ${rest[0].file}`, `${sp(n + 2)}caption: ${q(rest[0].caption)}`);
    i = 1;
  }
  if (i < rest.length) {
    out.push(`${sp(n)}block:`);
    for (const b of rest.slice(i)) {
      if (b.type === "photo")
        out.push(`${sp(n + 2)}- photo:`, `${sp(n + 6)}file: ${b.file}`, `${sp(n + 6)}caption: ${q(b.caption)}`);
      else out.push(`${sp(n + 2)}- ${q(b.text)}`);
    }
  }
  return out;
}

/** A note's `comments:` line: none when they're on. */
const commentsLines = (comments) => (comments && comments !== "on" ? [`    comments: ${comments}`] : []);

export const noteLines = (key, title, blocks, post = false, comments = "on") => [
  `  - ${key}: ${q(title)}`,
  ...fieldLines(blocks, 4, [...(post ? ["    post: true"] : []), ...commentsLines(comments)]),
];

export const followUpLines = (key, blocks) => [`      - ${key}:`, ...fieldLines(blocks, 10)];

/** The lines of a file, with a record of what was changed, for the review. */
class Doc {
  constructor(text) {
    this.lines = text.split("\n");
    this.hunks = [];
  }
  get parsed() {
    return parseStatus(this.lines.join("\n"));
  }
  replace(start, count, added) {
    const before = this.lines[start - 1] ?? null;
    const removed = this.lines.splice(start, count, ...added);
    this.hunks.push({ start, before, removed, added });
  }
  get text() {
    return this.lines.join("\n");
  }
}

function setHeader(doc, values) {
  const { header } = doc.parsed;
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null) continue;
    // the change's `complete` is the file's `hung:` line (`complete:` in a file from before Nov. 6, 2026)
    const name = k === "complete" && !header.complete ? "hung" : k;
    const h = header[name];
    if (!h) throw new Conflict(`status.yaml has no "${name}:" line.`);
    const line = `${name}: ${v}`;
    if (doc.lines[h.line] !== line) doc.replace(h.line, 1, [line]);
  }
}

// the progress card's text, as the site reads it (src/ProgressCard.svelte in molund/omc5)
const CARD_TEXT_COMMENT = [
  "# the progress card's text, written by the Leash Log (the summary of the update or addendum just posted, or a position's",
  "# own words): shown through the end of card-text-until (BC time); card-text-from is the slug of the update whose comments",
  "# the card opens (none: the Trackside button)",
];
const CARD_TEXT_NAMES = ["card-text", "card-text-until", "card-text-from"];

/**
 * Writes the progress card's text into status.yaml's header, with its comment, in place of the one there, or after
 * `hung:`. No text takes the lines away. Nothing changes when they're already as they would be written.
 * @param {Doc} doc
 * @param {{ text: string, until: string, from?: string|null }} card `until`: the last day it shows, "2026-11-04";
 *   `from`: the slug of the update it came from.
 */
function setCardText(doc, { text, until, from }) {
  const clean = cleanText(text ?? "").trim();
  const block = clean
    ? [
        ...CARD_TEXT_COMMENT,
        `card-text: ${q(clean)}`,
        `card-text-until: ${until}`,
        ...(from ? [`card-text-from: ${from}`] : []),
      ]
    : [];
  const { header } = doc.parsed;
  const found = CARD_TEXT_NAMES.map((n) => header[n]?.line).filter((l) => l !== undefined);
  if (!found.length) {
    if (!block.length) return;
    const after = header.hung ?? header.complete;
    if (!after) throw new Conflict(`status.yaml has no "hung:" line.`);
    doc.replace(after.line + 1, 0, block);
    return;
  }
  const first = Math.min(...found);
  // its comment just above it goes with it
  const top = CARD_TEXT_COMMENT.every((l, i) => doc.lines[first - CARD_TEXT_COMMENT.length + i] === l)
    ? first - CARD_TEXT_COMMENT.length
    : first;
  const now = [...doc.lines.slice(top, first), ...[...found].sort((x, y) => x - y).map((l) => doc.lines[l])];
  if (now.join("\n") === block.join("\n")) return;
  // the others go, from the bottom up, and the text goes where the first one was
  for (const l of [...found].sort((x, y) => y - x)) if (l !== first) doc.replace(l, 1, []);
  doc.replace(top, first - top + 1, block);
}

/**
 * After an edit to an update's or addendum's summary: the card's text, still that summary from that update, becomes the
 * new one, keeping its last day and its update. Card text written by hand stays.
 * @param {Doc} doc
 * @param {object} head The header before the edit.
 * @param {string} noteKey The update (an addendum's parent).
 * @param {string} oldSummary
 * @param {object[]} blocks The edit's.
 */
function followSummary(doc, head, noteKey, oldSummary, blocks) {
  if (!head.cardText || head.cardTextFrom !== slugsOf(doc.parsed.notes).get(noteKey)) return;
  if (cleanText(oldSummary ?? "").trim() !== head.cardText) return;
  // a summary taken away leaves the card's text as it was
  if (!summaryOf(blocks).trim()) return;
  setCardText(doc, { text: summaryOf(blocks), until: head.cardTextUntil, from: head.cardTextFrom });
}

// gantry-cycles.yaml's velocity block: spans per week, and the series the progress card's chart is drawn from (a copy of the
// figure goes into status.yaml)
const VELOCITY_COMMENT = [
  "# the Clayton Clipper's velocity, written by the Leash Log on every push: spans per week, from how far the gantry got in",
  "# the week up to the latest step reported (the weekly shutdown allowed for). calculated-chart-data is the figure at each",
  "# step of the past 60 days, newest first, the first being spans-per-week itself; the site's build draws it as Trackside's",
  "# velocity chart, and the last 96 hours of it as the progress card's. status.yaml has a copy of spans-per-week",
];
// status.yaml's copy
const COPY_COMMENT = [
  "# the Clayton Clipper's velocity in spans per week, a copy of gantry-cycles.yaml's (where its earlier values are), written by the",
  "# Leash Log on every push",
];
// the first two lines the comment had while it also gave days per span
const OLD_VELOCITY_START = [
  "# the Clayton Clipper's velocity, written by the Leash Log on every push from gantry-cycles.yaml: working days per span and",
  "# spans per week, from how far the gantry got in the week up to the latest step reported (the weekly shutdown allowed",
];
const OLD_VELOCITY_COMMENTS = [
  // while calculated-chart-data held 96 hours
  [
    "# the Clayton Clipper's velocity, written by the Leash Log on every push: spans per week, from how far the gantry got in",
    "# the week up to the latest step reported (the weekly shutdown allowed for). calculated-chart-data is the figure at each",
    "# step of the past 96 hours, newest first, the first being spans-per-week itself; the site's build draws it as the progress",
    "# card's chart. status.yaml has a copy of spans-per-week",
  ],
  [
    "# the Clayton Clipper's velocity, written by the Leash Log on every push from gantry-cycles.yaml: working days per span over the",
    "# last three spans, and spans per week once the weekly shutdown is allowed for",
  ],
  [...OLD_VELOCITY_START, "# for), each with its value before it last changed (_previous)"],
  [...OLD_VELOCITY_START, "# for), each with its value before it last changed (-previous)"],
  [
    ...OLD_VELOCITY_START,
    "# for), each with its values at the earlier steps of the past 72 hours (-previous), newest first",
  ],
  [
    ...OLD_VELOCITY_START,
    "# for), each with its values at the earlier steps of the past 96 hours (-previous), newest first, with the span and",
    "# stage of the step each was timed by",
  ],
  [
    "# the Clayton Clipper's velocity, written by the Leash Log on every push from gantry-cycles.yaml: spans per week, from how far",
    "# the gantry got in the week up to the latest step reported (the weekly shutdown allowed for), with its values at the",
    "# earlier steps of the past 96 hours (-previous), newest first, with the span and stage of the step each was timed by",
  ],
  [
    "# the Clayton Clipper's velocity, written by the Leash Log on every push: spans per week, from how far the gantry got in",
    "# the week up to the latest step reported (the weekly shutdown allowed for), with its values at the earlier steps of the",
    "# past 96 hours (-previous), newest first, with the span and stage of the step each was timed by. status.yaml has a",
    "# copy of spans-per-week; the site's build draws the rest as the progress card's chart",
  ],
  // while the earlier values were in status.yaml, for the current span and the one before it
  [
    "# the Clayton Clipper's velocity, written by the Leash Log on every push from gantry-cycles.yaml: spans per week, from how far",
    "# the gantry got in the week up to the latest step reported (the weekly shutdown allowed for), with its values at the",
    "# earlier steps on the current span and the one before it (-previous), newest first, with the span and stage of the",
    "# step each was timed by",
  ],
];
// every name the velocity's lines have had: hyphens, and underscores earlier on Nov. 7, 2026; days per span is no longer
// written, and is removed where it's found
const VELOCITY_NAMES = [
  ...["days-per-span", "spans-per-week"].flatMap((k) =>
    [k, `${k}-previous`].flatMap((n) => [n, n.replaceAll("-", "_")]),
  ),
  "calculated-chart-data",
  "calculated_chart_data",
];

/**
 * Writes a velocity block into a file's header, replacing the one there (in any of the forms it has had, with its comment
 * just above it), or else putting it where `place` says. Nothing changes when the block is already as it would be written.
 * @param {string} text
 * @param {string[]} block Its lines, comment first.
 * @param {(header: object) => number} place The line to put a new block at.
 */
function writeVelocity(text, block, place) {
  const doc = new Doc(text);
  const { header } = doc.parsed;
  const found = VELOCITY_NAMES.map((n) => header[n]).filter(Boolean);
  if (found.length) {
    // the lines it has now, its comment just above them, written as one piece (as the Leash Log writes it)
    let from = Math.min(...found.map((h) => h.line));
    const to = Math.max(...found.map((h) => h.end));
    const comment = [VELOCITY_COMMENT, COPY_COMMENT, ...OLD_VELOCITY_COMMENTS].find((c) =>
      c.every((l, i) => doc.lines[from - c.length + i] === l),
    );
    if (comment) from -= comment.length;
    if (doc.lines.slice(from, to + 1).join("\n") !== block.join("\n")) doc.replace(from, to - from + 1, block);
    return { text: doc.text, hunks: doc.hunks };
  }
  doc.replace(place(header), 0, block);
  return { text: doc.text, hunks: doc.hunks };
}

/**
 * Writes status.yaml's copy of the velocity, spans per week, after `hung:`, or where it already is. The earlier values
 * are gantry-cycles.yaml's (setDeskVelocity): a status.yaml that still has them (in any of the forms they had on Nov. 7, 2026,
 * when they were here) loses them.
 * @param {string} text
 * @param {{ spansPerWeek: number|null }|null} v From lib/velocity.js; with no velocity the file is left as it is.
 * @returns {{ text: string, hunks: object[] }}
 */
export function setVelocity(text, v) {
  if (v?.spansPerWeek == null) return { text, hunks: [] };
  return writeVelocity(text, [...COPY_COMMENT, `spans-per-week: ${v.spansPerWeek.toFixed(2)}`], (header) => {
    const after = header.hung ?? header.complete;
    if (!after) throw new Conflict(`status.yaml has no "hung:" line.`);
    return after.line + 1;
  });
}

/**
 * Writes status.yaml's count of the spans ahead built by cranes (card.js's figuresFor, from its `span:`) on its `ahead:` line.
 * A file without the line is left as it is (it was added by hand), and so is one where it's already right.
 * @param {string} text status.yaml
 * @returns {{ text: string, hunks: object[] }}
 */
export function setAhead(text) {
  const doc = new Doc(text);
  const { header } = doc.parsed;
  const span = header.span ? +header.span.value : null;
  if (!span) return { text, hunks: [] };
  const line = `ahead: ${figuresFor(span).ahead}`;
  if (header.ahead && doc.lines[header.ahead.line] !== line) doc.replace(header.ahead.line, 1, [line]);
  return { text: doc.text, hunks: doc.hunks };
}

/**
 * Writes gantry-cycles.yaml's velocity block, above `entries:`, or where it already is: spans per week, with its values at the
 * earlier steps of the past 60 days under it, newest first, as a `- time: value` list, each with the span and stage of
 * the step it was timed by (lib/velocity.js's velocityHistory). It's written again from them each time, so older values
 * drop out and missing ones are filled in.
 * @param {string} deskText
 * @param {{ spansPerWeek: number|null }|null} v From lib/velocity.js; with no velocity the file is left as it is.
 * @param {{ key: string, spansPerWeek: number, span: number, stage: string }[]} [history] The earlier values, newest first.
 * @returns {{ text: string, hunks: object[] }}
 */
export function setDeskVelocity(deskText, v, history = []) {
  if (v?.spansPerWeek == null) return { text: deskText, hunks: [] };
  const block = [
    ...VELOCITY_COMMENT,
    `spans-per-week: ${v.spansPerWeek.toFixed(2)}`,
    // the figure now first (at the latest step), then the earlier ones
    ...(history.length
      ? [
          "calculated-chart-data:",
          `  - ${v.window.end}: ${v.spansPerWeek.toFixed(2)}`,
          ...history.map((h) => `  - ${h.key}: ${h.spansPerWeek.toFixed(2)}`),
        ]
      : []),
  ];
  return writeVelocity(deskText, block, (header) => {
    if (!header.entries) throw new Conflict(`gantry-cycles.yaml has no "entries:" line.`);
    return header.entries.line;
  });
}

const ARRIVAL_COMMENT = [
  "# when the gantry arrived at the span it's on, estimated by the Leash Log as for the velocity, while no arrival is logged for it.",
  '# Trackside shows it as "about"',
];

/**
 * Writes gantry-cycles.yaml's `estimated-arrival:`, above `entries:`, or takes it out when there's none to write.
 * @param {string} deskText
 * @param {{ span: number, key: string }|null} arrival The span the gantry is on, when its arrival there is an estimate.
 * @returns {{ text: string, hunks: object[] }}
 */
export function setEstimatedArrival(deskText, arrival) {
  const doc = new Doc(deskText);
  const { header } = doc.parsed;
  const line = arrival && `estimated-arrival: { span: ${arrival.span}, time: ${arrival.key} }`;
  const had = header["estimated-arrival"];
  if (had) {
    if (doc.lines[had.line] === line) return { text: deskText, hunks: [] };
    const commented = ARRIVAL_COMMENT.every((l, i) => doc.lines[had.line - ARRIVAL_COMMENT.length + i] === l);
    const from = had.line - (commented ? ARRIVAL_COMMENT.length : 0);
    doc.replace(from, had.line - from + 1, line ? [...ARRIVAL_COMMENT, line] : []);
  } else if (line) {
    if (!header.entries) throw new Conflict(`gantry-cycles.yaml has no "entries:" line.`);
    doc.replace(header.entries.line, 0, [...ARRIVAL_COMMENT, line]);
  }
  return { text: doc.text, hunks: doc.hunks };
}

function findNote(parsed, key) {
  const note = parsed.notes.find((n) => n.key === key);
  if (!note) throw new Conflict(`The note from ${shortDate(key)} isn't in status.yaml any more.`);
  return note;
}

function insertNote(doc, key, lines) {
  const parsed = doc.parsed;
  if (parsed.notesLine < 0) throw new Conflict('status.yaml has no "notes:" line.');
  if (parsed.notes.some((n) => n.key === key)) throw new Conflict(`status.yaml already has a note at ${key}.`);
  // newest first: before the first note that is older
  const next = parsed.notes.find((n) => compareKeys(n.key, key) < 0);
  const at = next
    ? next.start
    : (parsed.notes.length ? parsed.notes[parsed.notes.length - 1].end : parsed.notesLine) + 1;
  doc.replace(at, 0, lines);
}

const later = (a, b) => (!b || compareKeys(a, b) >= 0 ? a : b);

/**
 * A note's own part (up to `follow-up:`) with new text. Its `slug:`, `post:`, any `note-to-self:` and YAML comments stay, and
 * its `comments:` line too, unless a new setting is given (written after the summary).
 */
function editNote(doc, note, title, blocks, comments) {
  let last = note.fuLine >= 0 ? note.fuLine - 1 : note.end;
  while (last > note.start && doc.lines[last].trim() === "") last--;
  const own = doc.lines.slice(note.start + 1, last + 1);
  const keys = comments === undefined ? "slug|post|comments|featured|note-to-self" : "slug|post|featured|note-to-self";
  const kept = (l) => new RegExp(`^ {4}(${keys}):`).test(l) || /^\s*#/.test(l);
  const at = own.findIndex((l) => /^ {4}summary:/.test(l));
  const [summary, ...rest] = fieldLines(blocks, 4);
  if (comments !== undefined) rest.unshift(...commentsLines(comments));
  const lines = [
    title === note.title ? doc.lines[note.start] : `  - ${note.key}: ${q(title)}`,
    ...own.filter((l, i) => kept(l) && i < at),
    summary,
    ...own.filter((l, i) => kept(l) && i > at),
    ...rest,
  ];
  const count = last - note.start + 1;
  if (lines.join("\n") !== doc.lines.slice(note.start, last + 1).join("\n")) doc.replace(note.start, count, lines);
}

/** A note's `comments:` line set to a new value: written after its summary (and `post: true`), or taken out when on. */
function setComments(doc, note, comments) {
  let last = note.fuLine >= 0 ? note.fuLine - 1 : note.end;
  const own = (i) => i > note.start && i <= last;
  const at = doc.lines.findIndex((l, i) => own(i) && /^ {4}comments:/.test(l));
  const line = commentsLines(comments)[0];
  if (at >= 0) {
    if (line) {
      if (doc.lines[at] !== line) doc.replace(at, 1, [line]);
    } else doc.replace(at, 1, []);
    return;
  }
  if (!line) return;
  const summary = doc.lines.findIndex((l, i) => own(i) && /^ {4}summary:/.test(l));
  const post = doc.lines.findIndex((l, i) => own(i) && /^ {4}post:/.test(l));
  doc.replace(Math.max(summary, post, note.start) + 1, 0, [line]);
}

/**
 * A note's `featured:` line: written after its summary (and `post:` and `comments:`) when it differs from the default (an
 * update isn't featured, a blog post is), or taken out when it's back to the default.
 */
function setFeatured(doc, note, featured) {
  const last = note.fuLine >= 0 ? note.fuLine - 1 : note.end;
  const own = (i) => i > note.start && i <= last;
  const at = doc.lines.findIndex((l, i) => own(i) && /^ {4}featured:/.test(l));
  const line = `    featured: ${featured}`;
  const plain = featured === !!note.fields.post;
  if (at >= 0) {
    if (plain) doc.replace(at, 1, []);
    else if (doc.lines[at] !== line) doc.replace(at, 1, [line]);
    return;
  }
  if (plain) return;
  const after = Math.max(
    note.start,
    ...["summary", "post", "comments"].map((k) =>
      doc.lines.findIndex((l, i) => own(i) && new RegExp(`^ {4}${k}:`).test(l)),
    ),
  );
  doc.replace(after + 1, 0, [line]);
}

/** Takes lines out, and the blank lines after them, so the file never has two blank lines in a row. */
function removeLines(doc, start, end) {
  while (doc.lines[end + 1] === "" && end + 2 < doc.lines.length) end++;
  doc.replace(start, end - start + 1, []);
}

/** The site works out addresses from titles, so an edit or delete can shift them: any that moved gets its old one back. */
function keepAddresses(doc, before) {
  for (let i = 0; i < before.size; i++) {
    const notes = doc.parsed.notes;
    const after = slugsOf(notes);
    const moved = notes.find((n) => !n.fields.slug && before.has(n.key) && after.get(n.key) !== before.get(n.key));
    if (!moved) return;
    doc.replace(moved.start + 1, 0, [`    slug: ${before.get(moved.key)}`]);
  }
}

/**
 * Moves the note or addendum at `from` to the time stamp `to` (Edit card). A note goes to its new place among the notes; its
 * date title follows the new day, and then a `slug:` it kept from an earlier title goes too, so its address follows the
 * title. Every other note keeps its address. Returns the moved note's address before and after, or null for an addendum
 * or when nothing is there.
 */
function moveStamp(doc, from, to) {
  const parsed = doc.parsed;
  const note = parsed.notes.find((n) => n.key === from);
  if (note) {
    if (parsed.notes.some((n) => n.key === to)) throw new Conflict(`status.yaml already has a note at ${to}.`);
    const addresses = slugsOf(parsed.notes);
    const title = note.title === dateTitle(from) ? dateTitle(to) : note.title;
    const lines = doc.lines.slice(note.start, note.end + 1);
    lines[0] = title === note.title ? lines[0].replace(from, to) : `  - ${to}: ${q(title)}`;
    const moved = lines.filter((l, i) => !(i > 0 && title !== note.title && /^ {4}slug:/.test(l)));
    doc.replace(note.start, note.end - note.start + 1, []);
    insertNote(doc, to, moved);
    const old = addresses.get(from);
    addresses.delete(from);
    keepAddresses(doc, addresses);
    return { from: old, to: slugsOf(doc.parsed.notes).get(to) };
  }
  const parent = parsed.notes.find((n) => n.followUps.some((f) => f.key === from));
  if (parent) {
    if (parent.followUps.some((f) => f.key === to))
      throw new Conflict(`That note already has an addendum at ${clock(to)}.`);
    const fu = parent.followUps.find((f) => f.key === from);
    doc.replace(fu.start, 1, [doc.lines[fu.start].replace(from, to)]);
  }
  return null;
}

/**
 * When what the card showed is gone, `updated` goes back to the newest time left: a status update, a follow-up or a
 * record in gantry-cycles.yaml (a position). Blog posts never set it. With nothing left, it stays. Span and hung don't change.
 */
function fallBack(doc, removed, updated, deskKeys) {
  if (!removed.includes(updated)) return;
  const { notes } = doc.parsed;
  const left = [
    ...notes.filter((n) => !n.fields.post).map((n) => n.key),
    ...notes.flatMap((n) => n.followUps.map((f) => f.key)),
    ...deskKeys,
  ].filter((k) => k.includes("T") && !removed.includes(k));
  const newest = left.reduce((a, b) => (a && compareKeys(a, b) >= 0 ? a : b), null);
  if (newest) setHeader(doc, { updated: newest });
}

/**
 * Applies one change to the file's text.
 * @param {string} text
 * @param {object} change
 * @param {{ deskKeys?: string[] }} [context] gantry-cycles.yaml's time stamps, for where `updated` goes back to after a delete.
 * @returns {{ text: string, hunks: object[] }}
 * @throws {Conflict} when the change no longer fits the file.
 */
export function applyChange(text, change, { deskKeys = [] } = {}) {
  const doc = new Doc(text);
  const head = headerOf(doc.parsed);
  switch (change.kind) {
    case "move":
      setHeader(doc, { updated: change.time, span: change.span, complete: change.complete });
      // the card's text kept as it was (the position starts with it while it shows) keeps the update it came from
      setCardText(doc, {
        text: change.cardText,
        until: change.cardTextUntil ?? dayOf(change.time),
        from: cleanText(change.cardText ?? "").trim() === head.cardText ? head.cardTextFrom : null,
      });
      break;
    case "update": {
      // one older than the card (a position turned into an update, or a back-dated one) leaves the card as it is
      if (compareKeys(change.time, head.updated) >= 0)
        setHeader(doc, { updated: change.time, span: change.span, complete: change.complete });
      for (const r of change.retitle ?? []) {
        const note = findNote(doc.parsed, r.key);
        const lines = [`  - ${note.key}: ${q(r.title)}`];
        // keep its address: its current slug, unless it already has one
        if (!note.fields.slug && r.slug) lines.push(`    slug: ${r.slug}`);
        doc.replace(note.start, 1, lines);
      }
      insertNote(doc, change.time, noteLines(change.time, change.title, change.blocks, false, change.comments));
      // the card's text is its summary, unless it's older than the card
      if (compareKeys(change.time, head.updated) >= 0)
        setCardText(doc, {
          text: summaryOf(change.blocks),
          until: dayOf(change.time),
          from: slugsOf(doc.parsed.notes).get(change.time),
        });
      break;
    }
    case "blog":
      insertNote(doc, change.date, noteLines(change.date, change.title, change.blocks, true, change.comments));
      break;
    case "followup": {
      // the gantry it reports, only when it isn't older than the card
      if (change.gantry && compareKeys(change.time, head.updated) >= 0)
        setHeader(doc, { span: change.gantry.span, complete: change.gantry.complete });
      // the newest word moves the card's time stamp; a back-dated follow-up doesn't
      setHeader(doc, { updated: later(change.time, head.updated) });
      const note = findNote(doc.parsed, change.noteKey);
      if (note.followUps.some((f) => f.key === change.time))
        throw new Conflict(`That note already has an addendum at ${clock(change.time)}.`);
      const lines = followUpLines(change.time, change.blocks);
      if (note.fuLine >= 0) doc.replace(note.fuEnd + 1, 0, lines);
      else doc.replace(note.end + 1, 0, ["    follow-up:", ...lines]);
      // the card's text is its summary when Mike asked for that, unless it's older than the card
      // (one with no summary never changes it)
      if (change.cardText && summaryOf(change.blocks).trim() && compareKeys(change.time, head.updated) >= 0)
        setCardText(doc, {
          text: summaryOf(change.blocks),
          until: dayOf(change.time),
          from: slugsOf(doc.parsed.notes).get(change.noteKey),
        });
      break;
    }
    case "followup-edit": {
      const note = findNote(doc.parsed, change.noteKey);
      const fu = note.followUps.find((f) => f.key === change.fuKey);
      if (!fu) throw new Conflict(`The ${clock(change.fuKey)} addendum isn't in status.yaml any more.`);
      if (change.time !== change.fuKey && note.followUps.some((f) => f.key === change.time))
        throw new Conflict(`That note already has an addendum at ${clock(change.time)}.`);
      doc.replace(fu.start, fu.end - fu.start + 1, followUpLines(change.time, change.blocks));
      // it was the card's newest word: the card follows its new time
      if (change.fuKey === head.updated && change.time !== change.fuKey) setHeader(doc, { updated: change.time });
      followSummary(doc, head, change.noteKey, fu.fields.summary, change.blocks);
      break;
    }
    case "note-edit": {
      const addresses = slugsOf(doc.parsed.notes);
      const note = findNote(doc.parsed, change.noteKey);
      editNote(doc, note, change.title, change.blocks, change.comments);
      keepAddresses(doc, addresses);
      followSummary(doc, head, change.noteKey, note.fields.summary, change.blocks);
      break;
    }
    case "note-delete": {
      const addresses = slugsOf(doc.parsed.notes);
      const note = findNote(doc.parsed, change.noteKey);
      removeLines(doc, note.start, note.end);
      addresses.delete(note.key);
      keepAddresses(doc, addresses);
      fallBack(doc, [note.key, ...note.followUps.map((f) => f.key)], head.updated, deskKeys);
      break;
    }
    case "followup-delete": {
      const note = findNote(doc.parsed, change.noteKey);
      const fu = note.followUps.find((f) => f.key === change.fuKey);
      if (!fu) throw new Conflict(`The ${clock(change.fuKey)} addendum isn't in status.yaml any more.`);
      // the last one takes the list's `follow-up:` line with it
      removeLines(doc, note.followUps.length === 1 ? note.fuLine : fu.start, fu.end);
      fallBack(doc, [fu.key], head.updated, deskKeys);
      break;
    }
    case "comments":
      for (const { noteKey, comments, featured } of change.settings) {
        if (comments !== undefined) setComments(doc, findNote(doc.parsed, noteKey), comments);
        if (featured !== undefined) setFeatured(doc, findNote(doc.parsed, noteKey), featured);
      }
      break;
    case "card-text":
      setCardText(doc, { text: change.text, until: change.until, from: head.cardTextFrom });
      break;
    case "card-edit": {
      const moved = change.key && change.time !== change.key ? moveStamp(doc, change.key, change.time) : null;
      if (change.key && change.time !== change.key && head.updated === change.key)
        setHeader(doc, { updated: change.time });
      setHeader(doc, { span: change.span, complete: change.complete });
      // the Comments button stays on its update, at the update's new address when it was the one moved
      const from = moved && head.cardTextFrom === moved.from ? moved.to : head.cardTextFrom;
      setCardText(doc, { text: change.cardText, until: change.cardTextUntil, from });
      break;
    }
    case "desk-edit":
      break;
    case "desk-delete":
      fallBack(doc, [change.key], head.updated, deskKeys);
      break;
    default:
      throw new Conflict(`Unknown change "${change.kind}".`);
  }
  return { text: doc.text, hunks: doc.hunks };
}

/**
 * Applies a list of changes in order, skipping (and reporting) any that no longer fit.
 * @returns {{ text: string, results: Map<string, { ok: boolean, error?: string, hunks?: object[] }> }}
 */
export function applyAll(text, changes) {
  const results = new Map();
  for (const c of changes) {
    try {
      const r = applyChange(text, c);
      text = r.text;
      results.set(c.id, { ok: true, hunks: r.hunks });
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
      results.set(c.id, { ok: false, error: e.message });
    }
  }
  return { text, results };
}

/** The photos a change adds: [{ file, caption, photoId, asset }]. */
export const photosOf = (change) => (change.blocks ?? []).filter((b) => b.type === "photo" && b.file);

/** A suggested commit message, in the repo's style (a plain summary of what changed on the site). */
export function commitMessage(change, before) {
  const head = before ? headerOf(parseStatus(before)) : {};
  const note = before && change.noteKey ? parseStatus(before).notes.find((n) => n.key === change.noteKey) : null;
  const named = note ? nameOf(note.key, note.title) : "";
  switch (change.kind) {
    case "move": {
      // the stage the move itself implies (arrived at a new span, hung when marked so) isn't worth saying
      const implied = change.span !== head.span ? "arrived at span" : change.complete && !head.complete ? "hung" : null;
      const stage = stageOf(change);
      const logged = stage && stage !== implied ? ` and log ${stage}` : "";
      const memo =
        logged +
        (change.noteToSelf?.trim() ? " and add a note to self" : "") +
        (change.cardText?.trim() ? " with card text" : "");
      if (change.span !== head.span) return `Move the Clayton Clipper to span ${change.span}${memo}`;
      if (change.complete && !head.complete) return `Mark span ${change.span} as hung${memo}`;
      if (!change.complete && head.complete) return `Mark span ${change.span} as not hung${memo}`;
      return `Update the progress time to ${clock(change.time)} on ${shortDate(change.time)}${memo}`;
    }
    case "update":
      return DATE_TITLE.test(change.title)
        ? `Add ${nameOf(change.time, change.title)}`
        : `Add the update "${change.title}"`;
    case "blog":
      return `Add the blog post "${change.title}"`;
    case "followup":
      return `Add an addendum to ${named}`;
    case "card-text":
      return change.text?.trim() ? "Edit the progress card's text" : "Clear the progress card's text";
    case "followup-edit":
      return `Edit the ${clock(change.fuKey)} addendum to ${named}`;
    case "note-edit":
      return `Edit ${named}`;
    case "note-delete":
      return `Delete ${named}`;
    case "followup-delete":
      return `Delete the ${clock(change.fuKey)} addendum to ${named}`;
    case "comments": {
      const notes = before ? parseStatus(before).notes : [];
      const picked = change.settings.map((x) => notes.find((n) => n.key === x.noteKey)).filter(Boolean);
      const posts = picked.filter((n) => n.fields.post).length;
      const count = change.settings.length;
      const what =
        count === 1 && picked[0]
          ? nameOf(picked[0].key, picked[0].title)
          : `${count} ${posts === count ? "blog posts" : posts ? "updates and blog posts" : "updates"}`;
      const comments = change.settings.filter((x) => x.comments !== undefined);
      const stars = change.settings.filter((x) => x.featured !== undefined);
      if (comments.length && stars.length) return `Change the Trackside settings on ${what}`;
      if (stars.length) {
        const ins = new Set(stars.map((x) => x.featured));
        if (ins.size > 1) return `Change which of ${what} are featured on Trackside`;
        return ins.has(true) ? `Feature ${what} on Trackside` : `Stop featuring ${what} on Trackside`;
      }
      const values = new Set(comments.map((x) => x.comments));
      if (values.size > 1) return `Change the comments on ${what}`;
      const [v] = values;
      return v === "on"
        ? `Turn comments back on for ${what}`
        : v === "off"
          ? `Turn comments off on ${what}`
          : `Make the comments read-only on ${what}`;
    }
    case "card-edit": {
      const parts = [];
      if (change.span !== head.span) parts.push(`span ${change.span}`);
      if (!!change.complete !== !!head.complete)
        parts.push(`span ${change.span} ${change.complete ? "hung" : "not hung"}`);
      const text = cleanText(change.cardText ?? "").trim();
      if (text !== (head.cardText ?? "")) parts.push(text ? "its text" : "no text");
      else if (text && change.cardTextUntil !== head.cardTextUntil)
        parts.push(`its text until ${monthDay(change.cardTextUntil)}`);
      if (change.key && change.time !== change.key)
        parts.push(`the ${clock(change.key)} record moved to ${clock(change.time)} on ${monthDay(change.time)}`);
      return parts.length ? `Edit the progress card: ${parts.join(", ")}` : "Edit the progress card's latest record";
    }
    case "desk-edit":
      return `Edit the ${clock(change.key)} position record from ${monthDay(change.key)}`;
    case "desk-delete":
      return `Delete the ${clock(change.key)} position record from ${monthDay(change.key)}`;
    default:
      return "Update status.yaml";
  }
}
