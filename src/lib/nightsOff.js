// Stretches with no second shift: only the day shift or only the night shift working, listed by hand in shift-schedule.yaml under
// `no-second-shift:`. Each says which shift is `working`, and has a start and maybe an end, both dates: the first and the last
// day without the other one (an open stretch, with no end, is still going).
//
//   no-second-shift:
//     - working: day       # no night shift, from 8 p.m. on the start
//       start: 2026-12-13
//       end: 2027-01-05
//     - working: night     # no day shift, from 7 a.m. on the start (the Highway 15 crossing, worked only at night)
//       start: 2026-12-01
//       end: 2026-12-12
//
// The shift clock (lib/velocity.js), which the stage shares and the estimated steps use, leaves the other shift out, so the
// stages aren't stretched by hours nobody worked. Working time doesn't change: the lost shifts count against the pace.
//
// Here they're nights off (the day shift working) and days off (the night shift working). The file had a list for each until
// this one: `night-shift-off:` and `day-shift-off:`, a start and maybe an end each. Those are still read, beside it.
import { isDateOnly, parseKey } from "./time.js";
import { scanList } from "./shutdowns.js";

const DAY = 24 * 3600 * 1000;
const FIELDS = new Set(["start", "end"]);
const ONE_SHIFT_FIELDS = new Set(["working", ...FIELDS]);

/**
 * @typedef {object} NightsOff
 * @property {string} label What it's called, for messages: "No second shift from 2026-12-13", or "Night shift off from
 *   2026-11-16" in the old list.
 * @property {string|null} start As written.
 * @property {string|null} end As written, if it has one.
 * @property {number} startMs BC midnight at the start of `start`'s day; NaN when it isn't a date.
 * @property {number} endMs BC midnight after `end`'s day, Infinity while it's open, NaN when it can't be worked out.
 * @property {boolean} open Still going: no end.
 * @property {number|null} nights How many nights it covers (weekly-shutdown nights included), null while open.
 * @property {string[]} errors What's wrong with it. It's left out of the shift clock while it has any.
 * @property {string[]} warnings What's odd about it, but doesn't stop it counting.
 * @property {number} line The line of the file its entry starts on (1 for the first).
 */

// the list, and the two old ones: their key in the file, what to call one of their stretches, and which shift is working
const ONE_SHIFT = { key: "no-second-shift", name: "No second shift" };
const NIGHTS = { key: "night-shift-off", name: "Night shift off", working: "day" };
const DAYS = { key: "day-shift-off", name: "Day shift off", working: "night" };

/**
 * The nights off in shift-schedule.yaml: `no-second-shift:` with the day shift working, and the old `night-shift-off:` list,
 * whose `keys` and `unreadable` lines these are, like scanShutdowns.
 * @returns {{ nightsOff: NightsOff[], keys: number[], unreadable: { line: number, text: string }[] }}
 */
export function scanNightsOff(text) {
  const { list, keys, unreadable } = scanOff(text, NIGHTS);
  return { nightsOff: list, keys, unreadable };
}

/**
 * The days off, with the night shift working, and the old `day-shift-off:` list, like scanNightsOff: the stretches are NightsOff too, with `nights` counting days.
 * @returns {{ daysOff: NightsOff[], keys: number[], unreadable: { line: number, text: string }[] }}
 */
export function scanDaysOff(text) {
  const { list, keys, unreadable } = scanOff(text, DAYS);
  return { daysOff: list, keys, unreadable };
}

function scanOff(text, which) {
  const { items, keys, unreadable } = scanList(text, which.key, FIELDS);
  const one = scanList(text, ONE_SHIFT.key, ONE_SHIFT_FIELDS).items.filter((i) => i.fields.working === which.working);
  const list = [...one.map((item) => offOf(item, ONE_SHIFT)), ...items.map((item) => offOf(item, which))];
  flagOverlaps(list);
  return { list, keys, unreadable };
}

function flagOverlaps(list) {
  const ok = list.filter((n) => n.errors.length === 0);
  for (let i = 0; i < ok.length; i++)
    for (let j = i + 1; j < ok.length; j++) {
      const [a, b] = [ok[i], ok[j]];
      if (a.startMs < b.endMs && b.startMs < a.endMs) {
        a.warnings.push(`overlaps ${b.label}`);
        b.warnings.push(`overlaps ${a.label}`);
      }
    }
}

/** The nights off in shift-schedule.yaml, in the order written. None gives []. */
export const parseNightsOff = (text) => scanNightsOff(text).nightsOff;
/** The days off in shift-schedule.yaml, in the order written. None gives []. */
export const parseDaysOff = (text) => scanDaysOff(text).daysOff;

/**
 * Everything wrong with shift-schedule.yaml's no-second-shift list, as checkShutdowns gives it for the irregular shutdowns. No
 * two stretches can overlap, whichever shift is working, or neither would be.
 * @returns {{ line: number, level: "error"|"warning", message: string }[]} In file order.
 */
export function checkOneShift(text) {
  const { items, keys, unreadable } = scanList(text, ONE_SHIFT.key, ONE_SHIFT_FIELDS);
  const list = items.map((item) => {
    const n = offOf(item, ONE_SHIFT);
    const { working } = item.fields;
    if (working !== "day" && working !== "night")
      n.errors.push(
        working ? `working "${working}" isn't day or night` : "doesn't say which shift is working (day or night)",
      );
    return n;
  });
  flagOverlaps(list);
  return problemsIn(list, ONE_SHIFT, keys, unreadable);
}

/**
 * Everything wrong with shift-schedule.yaml's old night-shift-off list, as checkShutdowns gives it for the irregular shutdowns.
 * @returns {{ line: number, level: "error"|"warning", message: string }[]} In file order.
 */
export const checkNightsOff = (text) => checkOff(text, NIGHTS);
/** Everything wrong with the old day-shift-off list, like checkNightsOff. */
export const checkDaysOff = (text) => checkOff(text, DAYS);

function checkOff(text, which) {
  const { list, keys, unreadable } = scanOff(text, which);
  // the no-second-shift list's own are checkOneShift's
  const own = new Set(scanList(text, which.key, FIELDS).items.map((i) => i.line));
  return problemsIn(
    list.filter((n) => own.has(n.line)),
    which,
    keys,
    unreadable,
  );
}

function problemsIn(list, which, keys, unreadable) {
  const out = [];
  if (keys.length > 1)
    out.push({ line: keys[1], level: "error", message: `${which.key}: is in the file more than once` });
  for (const u of unreadable)
    out.push({ line: u.line, level: "error", message: `this line can't be read: ${u.text.trim()}` });
  for (const n of list) {
    for (const e of n.errors) out.push({ line: n.line, level: "error", message: `${n.label}: ${e}` });
    for (const w of n.warnings) out.push({ line: n.line, level: "warning", message: `${n.label}: ${w}` });
  }
  return out.sort((a, b) => a.line - b.line);
}

// a date, "2026-11-16": a time stamp isn't one, since a night is either off or worked
const dateMs = (v) => (isDateOnly(v) ? parseKey(v).getTime() : NaN);

function offOf({ line, fields: raw, unknown }, which) {
  const errors = [],
    warnings = [];
  for (const name of unknown) warnings.push(`unknown field "${name}" is ignored`);
  const start = raw.start || null,
    end = raw.end || null;
  const startMs = start ? dateMs(start) : NaN;
  if (isNaN(startMs)) errors.push(start ? `start "${start}" isn't a date (2026-11-16)` : "no start");
  let endMs = Infinity;
  if (end) {
    endMs = dateMs(end) + DAY;
    if (isNaN(endMs)) errors.push(`end "${end}" isn't a date (2026-11-16)`);
    else if (endMs <= startMs) errors.push("end is before start");
  }
  const valid = errors.length === 0;
  return {
    label: `${which.name} from ${start ?? "?"}`,
    start,
    end,
    startMs,
    endMs: valid ? endMs : NaN,
    open: valid && !end,
    nights: valid && end ? Math.round((endMs - startMs) / DAY) : null,
    errors,
    warnings,
    line,
  };
}

/** The ranges the shift clock leaves the night shifts out of, in ms: [first night's BC midnight, the day after the last's). */
export const nightRangesOf = (nightsOff = []) =>
  nightsOff.filter((n) => n.errors.length === 0).map((n) => [n.startMs, n.endMs]);
/** The same for the days off: [first day's BC midnight, the day after the last's), which the shift clock leaves the day shifts out of. */
export const dayRangesOf = nightRangesOf;
