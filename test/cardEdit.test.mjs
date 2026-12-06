// Edit card's change: the card's own lines in status.yaml and the newest record in gantry-cycles.yaml, edited together, with
// a post at the record's time stamp moving with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChange, commitMessage } from "../src/lib/changes.js";
import { applyBoth } from "../src/lib/deskChanges.js";
import { formatDesk, parseDesk } from "../src/lib/deskFile.js";
import { headerOf, parseStatus } from "../src/lib/statusFile.js";
import { slugsOf } from "../src/lib/titles.js";

const STATUS = `updated: 2026-12-06T12:30-07:00
span: 46
hung: false
# the progress card's text, written by the Leash Log (the summary of the update or addendum just posted, or a position's
# own words): shown through the end of card-text-until (BC time); card-text-from is the slug of the update whose comments
# the card opens (none: the Trackside button)
card-text: "No work last night."
card-text-until: 2026-12-06
card-text-from: construction-update-for-sunday-dec-6-2026
notes:
  - 2026-12-06T12:30-07:00: "Clayton Clipper construction update for Sunday, Dec. 6, 2026"
    summary: "No work last night."
  - 2026-12-05T07:00-07:00: "The Surrey Sprinter hangs its final segment"
    summary: "The Sprinter is done."
`;
const DESK = formatDesk([
  { key: "2026-12-06T12:30-07:00", span: 46, stage: "arrived at span", progress: null, noteToSelf: "" },
  { key: "2026-12-05T07:00-07:00", span: 46, stage: "arrived at span", progress: null, noteToSelf: "" },
]);
const KEY = "2026-12-06T12:30-07:00";
const base = {
  kind: "card-edit",
  key: KEY,
  time: KEY,
  span: 46,
  complete: false,
  cardText: "No work last night.",
  cardTextUntil: "2026-12-06",
  stage: "arrived at span",
  progress: null,
  noteToSelf: "",
};

test("an Edit card change with nothing changed changes nothing", () => {
  const r = applyBoth({ status: STATUS, desk: DESK }, base);
  assert.equal(parseStatus(r.status).notes.length, 2);
  assert.deepEqual(applyChange(STATUS, base).hunks, []);
});

test("one span goes to both files, with hung, the card's text and its step", () => {
  const change = {
    ...base,
    span: 47,
    complete: true,
    cardText: "Moved.",
    cardTextUntil: "2026-12-07",
    stage: "hung",
    noteToSelf: "Saw it",
  };
  const r = applyBoth({ status: STATUS, desk: DESK }, change);
  const head = headerOf(parseStatus(r.status));
  assert.equal(head.span, 47);
  assert.equal(head.complete, true);
  assert.equal(head.cardText, "Moved.");
  assert.equal(head.cardTextUntil, "2026-12-07");
  // the Comments button stays on its update
  assert.equal(head.cardTextFrom, "construction-update-for-sunday-dec-6-2026");
  const e = parseDesk(r.desk).find((x) => x.key === KEY);
  assert.equal(e.span, 47);
  assert.equal(e.stage, "hung");
  assert.equal(e.noteToSelf, "Saw it");
  assert.equal(commitMessage(change, STATUS), "Edit the progress card: span 47, span 47 hung, its text");
});

test("moving the time stamp to another day moves its update, its date title and address, and the card's", () => {
  const to = "2026-12-05T21:15-07:00";
  const r = applyBoth({ status: STATUS, desk: DESK }, { ...base, time: to });
  const parsed = parseStatus(r.status);
  const note = parsed.notes.find((n) => n.key === to);
  assert.equal(note.title, "Clayton Clipper construction update for Saturday, Dec. 5, 2026");
  assert.ok(!parsed.notes.some((n) => n.key === KEY));
  // still newest first
  assert.deepEqual(
    parsed.notes.map((n) => n.key),
    [to, "2026-12-05T07:00-07:00"],
  );
  const head = headerOf(parsed);
  assert.equal(head.updated, to);
  assert.equal(slugsOf(parsed.notes).get(to), "construction-update-for-saturday-dec-5-2026");
  assert.equal(head.cardTextFrom, "construction-update-for-saturday-dec-5-2026");
  const keys = parseDesk(r.desk).map((e) => e.key);
  assert.ok(keys.includes(to) && !keys.includes(KEY));
  assert.match(commitMessage({ ...base, time: to }, STATUS), /the 12:30 PM record moved to 9:15 PM on Dec\. 5/);
});

test("a slug kept from an earlier title goes when the date title moves, so the address follows", () => {
  const withSlug = STATUS.replace(
    '    summary: "No work last night."',
    '    slug: an-old-address\n    summary: "No work last night."',
  );
  const to = "2026-12-05T21:15-07:00";
  const r = applyChange(withSlug, { ...base, time: to });
  const parsed = parseStatus(r.text);
  assert.equal(slugsOf(parsed.notes).get(to), "construction-update-for-saturday-dec-5-2026");
  assert.doesNotMatch(r.text, /an-old-address/);
});

test("a move on the same day keeps the title and address", () => {
  const to = "2026-12-06T13:00-07:00";
  const r = applyChange(STATUS, { ...base, time: to });
  const parsed = parseStatus(r.text);
  assert.equal(parsed.notes[0].title, "Clayton Clipper construction update for Sunday, Dec. 6, 2026");
  assert.equal(slugsOf(parsed.notes).get(to), "construction-update-for-sunday-dec-6-2026");
});

test("a move onto another record's time stamp doesn't fit", () => {
  const r = (() => {
    try {
      applyBoth({ status: STATUS, desk: DESK }, { ...base, time: "2026-12-05T07:00-07:00" });
      return null;
    } catch (e) {
      return e.message;
    }
  })();
  assert.match(r, /already has a note/);
});
