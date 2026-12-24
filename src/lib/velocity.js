// The Clayton Clipper's velocity: the spans per week it builds, from the steps tagged in gantry-cycles.yaml, with a week's shutdown
// allowed for.
//
// The velocity is how far the gantry got in the week (168 hours) up to the step reported most recently, so it moves with
// every step logged. The recent gaps between steps give each stage's share of a span's cycle, in shift hours (no time
// passes in a shift break or the shutdown), and that places every step along the gantry's progress, in spans: the place a
// week before the last step is read off between the steps either side of it, and so is a stage or arrival that wasn't
// logged. Working time leaves out only the weekly shutdown: Friday night, 6 p.m. Friday to 7 a.m. Saturday, and Saturday
// night and Sunday's day shift, 3 p.m. Saturday (a shorter day) to 8 p.m. Sunday, BC time. A step logged in the evening at the start of
// either is overtime: that part of the shutdown starts at the step instead.
import { parseKey, toKey } from "./time.js";
import { STAGES } from "./stages.js";
import { isDoubleGirder } from "./doubleGirder.js";
import { HOLIDAY_CAP_HOURS, rangesOf, typeInfo } from "./shutdowns.js";
import { dayRangesOf, nightRangesOf } from "./nightsOff.js";

// The irregular shutdowns of the file being worked on (lib/shutdowns.js), as time ranges in ms, while a calculation runs:
// `off` are all of them (no gantry work in them: the shift clock leaves them out, and a step reported in one is counted at its
// start), `excused` the holidays (which leave working time too). It's set from the entries' `shutdowns` (what parseDesk
// returns carries them) by the calculations that take entries; a copy of the entries that has lost them (a filter) keeps
// whatever the caller set. `nightsOff` are the nights with no night shift (lib/nightsOff.js), from the entries' `nightsOff`:
// [the first night's BC midnight, the midnight after the last's), which the shift clock leaves the night shifts out of;
// `daysOff` the same for the days with no day shift, from the entries' `daysOff`.
let calendar = { off: [], excused: [], nightsOff: [], daysOff: [] };
/** Runs a calculation with the entries' irregular shutdowns, nights off and days off in force. */
export function withCalendar(entries, fn) {
  if (!entries?.shutdowns && !entries?.nightsOff && !entries?.daysOff) return fn();
  const before = calendar;
  calendar = {
    ...rangesOf(entries.shutdowns),
    nightsOff: nightRangesOf(entries.nightsOff),
    daysOff: dayRangesOf(entries.daysOff),
  };
  try {
    return fn();
  } finally {
    calendar = before;
  }
}
const scoped =
  (fn) =>
  (entries, ...rest) =>
    withCalendar(entries, () => fn(entries, ...rest));

// the spans before the newest that the stage shares are fitted on, and the velocity panel lists steps for
export const WINDOW = 3;
// the velocity's reach back from the latest step: a week, which always holds exactly one shutdown
const WEEK_HOURS = 168;
// how far back gantry-cycles.yaml keeps the velocity's earlier values (velocityHistory), from the latest step: 60 days, for the
// velocity chart on the site's Trackside page (the progress card's mini chart shows the last 96 hours of them)
export const HISTORY_HOURS = 60 * 24;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
// the shutdown, as [start, hours], the start in hours from the start of a BC week (Sunday 00:00): Friday 18:00 to
// Saturday 07:00, and Saturday 15:00 to Sunday 20:00
const SHUTDOWNS = [
  [5 * 24 + 18, 13], // Friday 18:00
  [6 * 24 + 15, 29], // Saturday 15:00
];
export const WORKING_DAYS_PER_WEEK = 7 - SHUTDOWNS.reduce((total, [, hours]) => total + hours, 0) / 24;
// BC time is UTC−7 all year in status.yaml's time stamps
const bc = (d) => new Date(d.getTime() - 7 * HOUR);
// the shifts, in hours from a BC midnight: Friday's and Saturday's night shifts and Sunday's day shift are the shutdown,
// and Saturday's day shift is shorter
const DAY_SHIFT = [7, 17];
const SATURDAY_DAY_SHIFT = [7, 15];
const NIGHT_SHIFT = [20, 30];
// the stages' shares come from the steps since here: the ones before it were filled in from old posts, before the Leash Log tagged steps
export const SHARES_SINCE = "2026-11-03";
// the shift hours from a stage to the next, where the job says how long it should be: the pauses, each nearly one moment
// (hanger removal isn't one of them: how long it takes varies, so it's fitted like the rest). The Velocity page marks these
// stages with an hourglass.
export const KNOWN_HOURS = { "arrived at span": 0.5, hung: 1, glued: 1, "hangers down": 1 };
/** Whether a step's completion can be recorded: not for the pauses (KNOWN_HOURS), which are too short to see part way through. */
export const canRecordProgress = (stage) => !(stage in KNOWN_HOURS);
// how hard a segment's length is pulled toward that, or toward the average; the gaps logged are worth 1 each
const FIRM = 10;
const LIGHT = 0.05;
const QUARTER = HOUR / 4;

/**
 * Hours between two Dates that aren't in a shutdown: the weekly one, and the excused irregular ones (holidays), where the two
 * overlap counted once. `logged`, the times of the steps logged (ms): one in a weekly shutdown's evening is overtime, so that
 * shutdown starts at the latest of them instead. `excused` can be given to leave the holidays out of the sum or put others in.
 */
export function workingHours(from, to, logged = [], excused = calendar.excused) {
  if (to <= from) return 0;
  const [a, b] = [from.getTime(), to.getTime()];
  const off = [];
  const add = (s, e) => {
    const [lo, hi] = [Math.max(s, a), Math.min(e, b)];
    if (hi > lo) off.push([lo, hi]);
  };
  // the Sunday 00:00 (BC) on or before `from`, a week back to catch a shutdown already under way
  const f = bc(from);
  let weekStart = Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()) - f.getUTCDay() * DAY - 7 * DAY;
  for (; weekStart + 7 * HOUR < b + 7 * DAY; weekStart += 7 * DAY) {
    for (const [start, hours] of SHUTDOWNS) {
      let s = weekStart + 7 * HOUR + start * HOUR; // back to real time
      const e = s + hours * HOUR;
      // the evening, up to midnight: a step logged in it is the day shift's overtime
      const evening = s + (24 - (start % 24)) * HOUR;
      for (const t of logged) if (t > s && t < evening) s = t;
      add(s, e);
    }
  }
  for (const [s, e] of excused) add(s, e);
  off.sort((x, y) => x[0] - y[0]);
  let removed = 0,
    reached = -Infinity;
  for (const [lo, hi] of off) {
    removed += Math.max(0, hi - Math.max(lo, reached));
    reached = Math.max(reached, hi);
  }
  return (b - a - removed) / HOUR;
}

function* rawShiftsFrom(from) {
  const f = bc(from);
  // the day before: its night shift runs into this morning
  let midnight = Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()) + 7 * HOUR - DAY;
  for (; ; midnight += DAY) {
    const weekday = bc(new Date(midnight)).getUTCDay();
    // a day off has no day shift, and a night off no night shift; the other shift still works
    const dayOff = calendar.daysOff.some(([s, e]) => s <= midnight && midnight < e);
    if (weekday !== 0 && !dayOff)
      yield (weekday === 6 ? SATURDAY_DAY_SHIFT : DAY_SHIFT).map((h) => midnight + h * HOUR);
    const off = calendar.nightsOff.some(([s, e]) => s <= midnight && midnight < e);
    if (weekday !== 5 && weekday !== 6 && !off) yield NIGHT_SHIFT.map((h) => midnight + h * HOUR);
  }
}

/** A shift with the irregular shutdowns cut out of it: in pieces, or nothing. */
function* clipped([start, end]) {
  let at = start;
  for (const [s, e] of [...calendar.off].sort((x, y) => x[0] - y[0])) {
    if (e <= at || s >= end) continue;
    if (s > at) yield [at, s];
    at = Math.max(at, e);
    if (at >= end) return;
  }
  if (at < end) yield [at, end];
}

function* shiftsFrom(from) {
  // an open shutdown has no end, so there are no shifts once it starts: without this the walk through the shifts, each cut to
  // nothing, would never stop
  const horizon = Math.min(Infinity, ...calendar.off.filter(([, end]) => end === Infinity).map(([start]) => start));
  for (const shift of rawShiftsFrom(from)) {
    if (shift[0] >= horizon) return;
    yield* clipped(shift);
  }
}

/** Hours between two Dates that are inside a shift. */
export function shiftHours(from, to) {
  let total = 0;
  for (const [start, end] of shiftsFrom(from)) {
    if (start >= to.getTime()) break;
    total += Math.max(0, Math.min(end, to.getTime()) - Math.max(start, from.getTime()));
  }
  return total / HOUR;
}

/** The Date some shift hours after a Date, or undefined when there aren't that many left (an open shutdown ends them). */
export function afterShiftHours(from, hours) {
  let left = hours * HOUR;
  for (const [shiftStart, end] of shiftsFrom(from)) {
    const start = Math.max(shiftStart, from.getTime());
    if (end <= start) continue;
    // (a millisecond over is rounding)
    if (left <= end - start + 1) return new Date(Math.min(start + left, end));
    left -= end - start;
  }
}

/**
 * When a step reported at a time counts as having happened. There's no gantry work in an irregular shutdown, so a step reported
 * during one happened before it: it's counted at the shutdown's start (the report stays as it was written, in the entries).
 * @param {string} key
 * @returns {string} The same key, or the start of the shutdown it fell in.
 */
export function countedAt(key) {
  let t = parseKey(key).getTime();
  const reported = t;
  // moved to a start that's itself inside an earlier shutdown, so on until it isn't
  for (let moved = true; moved;) {
    moved = false;
    for (const [s, e] of calendar.off)
      if (s < t && t < e) {
        t = s;
        moved = true;
      }
  }
  return t === reported ? key : toKey(new Date(t));
}

/** For each span, the earliest time stamp each step was seen: { [span]: { [stage]: key } }. */
export const stepsBySpan = scoped(function stepsBySpan(entries) {
  const out = {};
  for (const e of entries) {
    if (!e.span || !e.stage) continue;
    const s = (out[e.span] ??= {});
    const key = countedAt(e.key);
    if (!s[e.stage] || parseKey(key) < parseKey(s[e.stage])) s[e.stage] = key;
  }
  return out;
});

/**
 * The days each span took, from its arrival to the next span's arrival: { [span]: { start, end, shutdown } }. `end` is null
 * for the newest span (or one whose next arrival wasn't logged), `shutdown` whether the weekly shutdown fell inside it.
 * A span with no logged arrival isn't in it.
 */
export const spanDays = scoped(function spanDays(entries) {
  const by = stepsBySpan(entries);
  const logged = loggedTimes(entries);
  const out = {};
  for (const [span, steps] of Object.entries(by)) {
    const start = steps[STAGES[0]];
    if (!start) continue;
    const end = by[Number(span) + 1]?.[STAGES[0]] ?? null;
    const [a, b] = [parseKey(start), end && parseKey(end)];
    out[span] = { start, end, shutdown: !!end && workingHours(a, b, logged) < (b - a) / HOUR };
  }
  return out;
});

/** Every step, in the order logged: [{ span, index (in STAGES), at (a Date) }]. */
function allSteps(entries) {
  const out = [];
  for (const [span, steps] of Object.entries(stepsBySpan(entries)))
    for (const [stage, key] of Object.entries(steps)) {
      const index = STAGES.indexOf(stage);
      if (index >= 0) out.push({ span: Number(span), index, at: parseKey(key) });
    }
  return out.sort((a, b) => a.at - b.at || a.span - b.span || a.index - b.index);
}

// the times of everything logged (ms), for workingHours' overtime: each step, and each check-in repeating one, since the
// gantry was seen working then all the same
export const loggedTimes = (entries) =>
  entries.filter((e) => e.span && e.stage).map((e) => parseKey(countedAt(e.key)).getTime());

/**
 * How the cycle divides up: [{ stage, position, share }] in cycle order, `position` how far through the cycle the stage
 * comes and `share` how much of it runs from there to the next stage, both as fractions.
 *
 * The cycle is a loop of one segment per stage. Each gap between neighbouring steps since SHARES_SINCE, on the spans the
 * velocity covers, says what the segments it crosses add up to in shift hours, and the lengths are the non-negative least
 * squares fit of those gaps. A segment with a known length is pulled firmly to it, the rest lightly to the average, which fills
 * in what was never logged.
 *
 * The double girder spans are left out altogether: the gantry only crawls across them, so their steps, and any gap that runs
 * across one, say nothing about how long a stage takes. The spans the velocity covers are the newest span and the three before
 * it that aren't double girder.
 */
export const stageShares = scoped(function stageShares(entries) {
  const steps = allSteps(entries).filter((t) => !isDoubleGirder(t.span));
  const top = Math.max(0, ...steps.map((t) => t.span));
  // the newest span and the WINDOW before it, double girder spans skipped
  const spans = [];
  for (let span = top; span > 0 && spans.length <= WINDOW; span--) if (!isDoubleGirder(span)) spans.push(span);
  const since = parseKey(SHARES_SINCE);
  const used = steps.filter((t) => t.at >= since && spans.includes(t.span));
  const n = STAGES.length;
  const gaps = [];
  for (let i = 0; i + 1 < used.length; i++) {
    const [a, b] = [used[i], used[i + 1]];
    const crossed = (b.span - a.span) * n + b.index - a.index;
    // reported out of order: it says nothing about the length
    if (crossed <= 0) continue;
    // across a double girder span: the crawl over it isn't part of any stage
    if (Array.from({ length: b.span - a.span }, (_, k) => a.span + 1 + k).some(isDoubleGirder)) continue;
    const counts = Array(n).fill(0);
    for (let c = 0; c < crossed; c++) counts[(a.index + c) % n]++;
    gaps.push({ counts, hours: shiftHours(a.at, b.at) });
  }
  const segments = gaps.reduce((t, g) => t + g.counts.reduce((x, y) => x + y, 0), 0);
  // with no gaps yet there's nothing to average: about a day and a half a cycle
  const average = gaps.reduce((t, g) => t + g.hours, 0) / segments || 4;
  const target = STAGES.map((stage) => KNOWN_HOURS[stage] ?? average);
  const weight = STAGES.map((stage) => (stage in KNOWN_HOURS ? FIRM : LIGHT));
  // coordinate descent: each length in turn, given the others, until they stop moving
  const lengths = Array(n).fill(average);
  for (let round = 0, moved = 1; round < 800 && moved > 1e-6; round++) {
    moved = 0;
    for (let k = 0; k < n; k++) {
      let sum = weight[k] * target[k];
      let bottom = weight[k];
      for (const g of gaps) {
        if (!g.counts[k]) continue;
        const others = g.counts.reduce((t, c, j) => (j === k ? t : t + c * lengths[j]), 0);
        sum += g.counts[k] * (g.hours - others);
        bottom += g.counts[k] * g.counts[k];
      }
      const length = Math.max(0, sum / bottom);
      moved = Math.max(moved, Math.abs(length - lengths[k]));
      lengths[k] = length;
    }
  }
  const total = lengths.reduce((a, b) => a + b, 0);
  let sofar = 0;
  return STAGES.map((stage, k) => {
    const position = sofar / total;
    sofar += lengths[k];
    return { stage, position, share: lengths[k] / total };
  });
});

/**
 * When each span's arrival was: { [span]: { key, estimated } }. A logged arrival as logged. A missing one is read off the
 * gantry's progress, in shift hours, between the nearest steps either side of it, to the quarter hour. With no step on one
 * side, the span isn't in it.
 */
export const arrivals = scoped(function arrivals(entries, shares = stageShares(entries)) {
  const steps = allSteps(entries);
  if (!steps.length) return {};
  const by = stepsBySpan(entries);
  const at = estimator(steps, shares);
  const spans = steps.map((t) => t.span);
  const out = {};
  for (let span = Math.min(...spans); span <= Math.max(...spans); span++) {
    const logged = by[span]?.[STAGES[0]];
    if (logged) {
      out[span] = { key: logged, estimated: false };
      continue;
    }
    const key = at(span);
    if (key) out[span] = { key, estimated: true };
  }
  return out;
});

/**
 * When the gantry reached a point in its progress (a span number plus how far through that span's cycle), read off between
 * the nearest steps either side of it in shift hours, to the quarter hour: a function of the point, giving a key, or null
 * with no step on one side.
 */
function estimator(steps, shares) {
  const origin = steps[0].at;
  const progress = steps
    .map((t) => ({ position: t.span + shares[t.index].position, at: t.at }))
    .sort((a, b) => a.position - b.position);
  return (point) => {
    const before = progress.filter((p) => p.position <= point).at(-1);
    const after = progress.find((p) => p.position > point);
    if (!before || !after) return null;
    const part = (point - before.position) / (after.position - before.position);
    // walking the shifts is slow, so only for the two steps used
    const [start, end] = [shiftHours(origin, before.at), shiftHours(origin, after.at)];
    const when = afterShiftHours(origin, start + (end - start) * part);
    if (!when) return null;
    return toKey(new Date(Math.round(when.getTime() / QUARTER) * QUARTER));
  };
}

/**
 * When a logged step was reported, if that isn't when it's counted: the step moved to the start of the shutdown it was reported
 * in. Null when it's counted where it was reported.
 */
function reportedAt(entries, { span, stage, key }) {
  const raw = entries
    .filter((e) => e.span === span && e.stage === stage && countedAt(e.key) === key)
    .map((e) => e.key)
    .sort((a, b) => parseKey(a) - parseKey(b))[0];
  return raw && raw !== key ? raw : null;
}

/**
 * Like sinceArrival, but lowest span first, with the steps that weren't logged estimated too, and spans whose arrival is an
 * estimate: [{ span, stage, key, hours, stepHours, estimated, progress }]. `progress` is the completion recorded with the
 * step's first report (0 to 99, a plain record the velocity doesn't use), or null with none. `stepHours` is the working time from the step to the next one,
 * a span's last running to the next span's arrival, and null with no next step to run to. A step is estimated the way an arrival is, between the nearest steps either side
 * of it, so a step still to come (nothing logged after it) isn't in it. A logged step also has `offHours`: the working time between
 * it and when it was expected, estimated the same way from the other steps, negative when it came earlier (null with no other
 * step on one side of it).
 */
export const stepsWithEstimates = scoped(function stepsWithEstimates(entries, shares = stageShares(entries)) {
  const steps = allSteps(entries);
  if (!steps.length) return [];
  const by = stepsBySpan(entries);
  const at = estimator(steps, shares);
  const arrived = arrivals(entries, shares);
  const logged = loggedTimes(entries);
  const out = [];
  for (const [span, arrival] of Object.entries(arrived)) {
    for (const [index, stage] of STAGES.entries()) {
      const logged = by[span]?.[stage];
      const key = index === 0 ? arrival.key : (logged ?? at(Number(span) + shares[index].position));
      if (!key) continue;
      const hours = workingHours(parseKey(arrival.key), parseKey(key), logged);
      if (hours > 0 || index === 0)
        out.push({
          span: Number(span),
          stage,
          key,
          hours,
          estimated: index === 0 ? arrival.estimated : !logged,
          // the completion recorded with the step's first report, the one it's listed at
          progress:
            entries
              .filter((e) => e.span === Number(span) && e.stage === stage)
              .reduce((a, b) => (!a || parseKey(b.key) < parseKey(a.key) ? b : a), null)?.progress ?? null,
        });
    }
  }
  out.sort((a, b) => a.span - b.span || a.hours - b.hours);
  return out.map((t, i) => {
    const next = out[i + 1];
    const stepHours =
      next && next.span <= t.span + 1 ? workingHours(parseKey(t.key), parseKey(next.key), logged) : null;
    // the weekly shutdown's hours in the gap to the next step, apart from any irregular shutdown's (a holiday's are left out of
    // stepHours too)
    const weeklyGap =
      stepHours == null
        ? null
        : (parseKey(next.key) - parseKey(t.key)) / HOUR - workingHours(parseKey(t.key), parseKey(next.key), logged, []);
    return {
      ...t,
      stepHours,
      weeklyGap,
      reported: t.estimated ? null : reportedAt(entries, t),
      offHours: t.estimated ? null : offHours(steps, shares, t, logged),
    };
  });
});

// how far a logged step is from when it was expected: estimated as if it hadn't been logged, from the other steps, in working hours,
// negative when it came earlier than expected
function offHours(steps, shares, t, logged) {
  const index = STAGES.indexOf(t.stage);
  const others = steps.filter((s) => s.span !== t.span || s.index !== index);
  if (!others.length) return null;
  const expected = estimator(others, shares)(t.span + shares[index].position);
  if (!expected) return null;
  const [a, b] = [parseKey(t.key), parseKey(expected)];
  return a < b ? -workingHours(a, b, logged) : workingHours(b, a, logged);
}

/**
 * When each span reached a stage: { [span]: { key, estimated } }, as logged, or read off the gantry's progress between the
 * nearest steps either side, the way a missing arrival is (so the arrival's are `arrivals`). With no step on one side, the
 * span isn't in it.
 */
function stageTimes(entries, shares, stage) {
  if (stage === STAGES[0]) return arrivals(entries, shares);
  const steps = allSteps(entries);
  if (!steps.length) return {};
  const by = stepsBySpan(entries);
  const at = estimator(steps, shares);
  const position = shares[STAGES.indexOf(stage)].position;
  const spans = steps.map((t) => t.span);
  const out = {};
  for (let span = Math.min(...spans); span <= Math.max(...spans); span++) {
    const logged = by[span]?.[stage];
    const key = logged ?? at(span + position);
    if (key) out[span] = { key, estimated: !logged };
  }
  return out;
}

/**
 * The cycles measured, newest first: { from: span, to: span, stage, start, end, startEstimated, endEstimated, hours }.
 * Only consecutive spans, each from a stage on one span to the same stage on the next (arrival, unless another is named),
 * logged or estimated, in working time.
 */
export const cycles = scoped(function cycles(entries, shares = stageShares(entries), stage = STAGES[0]) {
  const times = stageTimes(entries, shares, stage);
  const logged = loggedTimes(entries);
  const out = [];
  for (const n of Object.keys(times)
    .map(Number)
    .sort((a, b) => b - a)) {
    const [a, b] = [times[n - 1], times[n]];
    if (!a) continue;
    out.push({
      from: n - 1,
      to: n,
      stage,
      start: a.key,
      end: b.key,
      startEstimated: a.estimated,
      endEstimated: b.estimated,
      hours: workingHours(parseKey(a.key), parseKey(b.key), logged),
    });
  }
  return out;
});

/**
 * The arrival itself and each step logged after it, once, at its earliest, with the working hours since that arrival:
 * [{ span, stage, key, hours }]. Highest span first, then the shortest since arrival first (the arrival). A span with no logged arrival
 * has none.
 */
export const sinceArrival = scoped(function sinceArrival(entries) {
  const logged = loggedTimes(entries);
  const out = [];
  for (const [span, steps] of Object.entries(stepsBySpan(entries))) {
    const arrival = steps[STAGES[0]];
    if (!arrival) continue;
    for (const [stage, key] of Object.entries(steps)) {
      const hours = workingHours(parseKey(arrival), parseKey(key), logged);
      if (hours > 0 || stage === STAGES[0]) out.push({ span: Number(span), stage, key, hours });
    }
  }
  return out.sort((a, b) => b.span - a.span || a.hours - b.hours);
});

/**
 * The velocity at each earlier step of the 60 days before the latest one (`HISTORY_HOURS`), worked out again from the
 * steps logged by then, as if it were that moment: [{ key, spansPerWeek }], newest first. Older ones aren't in it, so a push keeps only the last 60 days; steps logged late are counted
 * where their time stamps put them.
 */
export const velocityHistory = scoped(function velocityHistory(entries) {
  const steps = allSteps(entries);
  if (!steps.length) return [];
  const last = steps.at(-1).at.getTime();
  const times = [...new Set(steps.map((t) => t.at.getTime()))].filter(
    (t) => t < last && t >= last - HISTORY_HOURS * HOUR,
  );
  const out = [];
  for (const t of times.sort((a, b) => b - a)) {
    const v = velocity(entries.filter((e) => parseKey(e.key).getTime() <= t));
    if (v?.spansPerWeek != null)
      out.push({
        key: toKey(new Date(t)),
        spansPerWeek: v.spansPerWeek,
      });
  }
  return out;
});

/**
 * Which way a velocity figure last went, from the header of the file holding its earlier values (gantry-cycles.yaml's; status.yaml's
 * before Nov. 8, 2026): the figure shown (to two decimals) against the value it had before. That's the newest of the
 * file's `-previous` values when the file already holds the figure shown, or else the file's own value (the figure shown
 * is new, with waiting changes or a new way of working it out). The forms status.yaml had on Nov. 7, 2026 are read too:
 * underscores in the keys, and a single `-previous` value.
 * @param {string} shown "2.83"
 * @param {object} header The file's parsed header (statusFile.js's parseStatus reads gantry-cycles.yaml's too)
 * @param {string} key "spans-per-week"
 * @returns {{ way: "up"|"down", from: string }|null} null when there's nothing to compare with, or it didn't move.
 */
export function trendOf(shown, header, key) {
  const field = (k) => header?.[k] ?? header?.[k.replaceAll("-", "_")];
  const now = field(key)?.value;
  // the new list has the figure now first, so the one before it is second; the old `-previous` list began with that one
  const data = field("calculated-chart-data");
  const before = field(`${key}-previous`);
  const earlier = data?.list ? data.list[1]?.value : (before?.list?.[0]?.value ?? (before?.value || undefined));
  const from = now === shown ? earlier : now;
  if (from == null || +from === +shown) return null;
  return { way: +shown > +from ? "up" : "down", from };
}

/**
 * How far along the gantry was at a step, in spans, for the velocity's distance: its span plus how far through the cycle the
 * step comes. A double girder span has no segments to build, and its arrival (the only step logged on one) counts as far as
 * "hangers down": the gantry only crawls across, so it's all but done with that span once it's on it.
 */
const GIRDER_STEP = STAGES.indexOf("hangers down");
const distanceAt = (t, shares) =>
  t.span + shares[isDoubleGirder(t.span) && t.index === 0 ? GIRDER_STEP : t.index].position;

/**
 * How far along the gantry was at a moment, in spans (a span number plus how far through that span's cycle), read off
 * between the logged steps either side of it on the shift clock, as an estimated step is. Null with no step on one side.
 * Steps logged out of order don't take it backwards.
 */
function progressAt(steps, shares, when) {
  const origin = steps[0].at;
  let furthest = -Infinity;
  const points = [];
  for (const t of steps) {
    furthest = Math.max(furthest, distanceAt(t, shares));
    points.push({ position: furthest, at: t.at });
  }
  const before = points.filter((p) => p.at <= when).at(-1);
  const after = points.find((p) => p.at > when);
  if (!before || !after) return null;
  // walking the shifts is slow, so only for the two steps used
  const [start, end] = [shiftHours(origin, before.at), shiftHours(origin, after.at)];
  const part = end > start ? (shiftHours(origin, when) - start) / (end - start) : 0;
  return before.position + (after.position - before.position) * part;
}

/**
 * The velocity now: how far the gantry got in the 168 hours (a week) up to the step reported most recently, so it moves
 * with every step logged. That step's own place is logged; the place a week before it is read off between the steps
 * either side. Spans per week is that distance, as it is: the week (with any holiday extending it) already holds a week's
 * work, so nothing is scaled.
 * @returns {{ spansPerWeek: number|null, stage: string, window: { start: string, end: string, from: number,
 *   to: number, span: number, extended: number, reported: string|null, days: string[] }|null, shares: object[], current: { span: number, since: string, days: number }|null }|null}
 *   `window`: its start and end (keys), and how far along the gantry was at each, in spans; `span`, the last step's span;
 *   `extended`, the hours a holiday in it extended the week by (0 with none); `reported`, when its last step was reported if
 *   it was counted earlier, at the start of a shutdown (else null); `days`, the moments 1, 2, … days before the last step,
 *   later than the start, reached back the way the week is, holidays skipped (keys).
 */
export const velocity = scoped(function velocity(entries, now = new Date()) {
  const shares = stageShares(entries);
  const steps = allSteps(entries);
  // the step logged last (allSteps is in the order logged), and its stage
  const last = steps.at(-1);
  const stage = last ? STAGES[last.index] : STAGES[0];
  const by = stepsBySpan(entries);
  const top = Math.max(0, ...Object.keys(by).map(Number));
  // the newest span's arrival, estimated (arrivals) when only a later step on it was logged
  const since = top ? (arrivals(entries, shares)[top]?.key ?? null) : null;
  const current = since
    ? { span: top, since, days: workingHours(parseKey(since), now, loggedTimes(entries)) / 24 }
    : null;
  // A holiday in the week extends it: the week reaches back 168 hours that aren't one, so a day off isn't a slow week. What
  // extends it is the holidays' excused hours (up to 24 each) outside the weekly shutdown, which a week already leaves out.
  // Reaching back by them can bring more of a holiday into the week, so it goes on until it stops. The days before the last
  // step (the Velocity page's markers) reach back the same way, 24 hours at a time.
  const excusedIn = (a, b) => workingHours(a, b, [], []) - workingHours(a, b, []);
  const reachBack = (hours) => {
    let extended = 0;
    for (let i = 0; i < 100; i++) {
      const more = excusedIn(new Date(last.at.getTime() - (hours + extended) * HOUR), last.at);
      if (Math.abs(more - extended) < 1e-9) break;
      extended = more;
    }
    return { at: new Date(last.at.getTime() - (hours + extended) * HOUR), extended };
  };
  const { at: start, extended } = last ? reachBack(WEEK_HOURS) : { at: null, extended: 0 };
  const from = last && progressAt(steps, shares, start);
  const to = last && distanceAt(last, shares);
  if (from == null || !(to > from))
    return current ? { spansPerWeek: null, stage, window: null, shares, current } : null;
  // the distance itself: how far the gantry got between the window's ends, with nothing scaled, so the steps in it add up to it
  const spansPerWeek = to - from;
  const end = toKey(last.at);
  const window = {
    start: toKey(start),
    end,
    from,
    to,
    span: last.span,
    extended,
    reported: reportedAt(entries, { span: last.span, stage: STAGES[last.index], key: end }),
    days: [],
  };
  for (let d = 1, at; (at = reachBack(d * 24).at) > start; d++) window.days.push(toKey(at));
  return { spansPerWeek, stage, window, shares, current };
});

/**
 * Each irregular shutdown in the file, newest first, with what it does to the velocity's week: `inWeek` its hours that fall in
 * the week, `extends` the hours it extends it by (a holiday's excused hours outside the weekly shutdown, up to 24; 0 for any other
 * type, which counts against the pace), and its `state` now: "upcoming", "on", "over", or "error" (left out of everything).
 * @param {object[]} entries What parseDesk returns.
 * @param {{ window: { start: string, end: string }|null }|null} v The velocity (`velocity(entries)`).
 * @param {Date} [now]
 */
export function shutdownEffects(entries, v, now = new Date()) {
  const week = v?.window && [parseKey(v.window.start), parseKey(v.window.end)];
  return [...(entries.shutdowns ?? [])]
    .sort((a, b) => (isNaN(b.startMs) ? -Infinity : b.startMs) - (isNaN(a.startMs) ? -Infinity : a.startMs) || 0)
    .map((shutdown) => {
      const info = typeInfo(shutdown.type);
      const valid = shutdown.errors.length === 0;
      let inWeek = 0,
        extended = 0;
      if (valid && week) {
        inWeek = Math.max(0, Math.min(shutdown.endMs, +week[1]) - Math.max(shutdown.startMs, +week[0])) / HOUR;
        if (info.excused) {
          const mine = [[shutdown.startMs, Math.min(shutdown.endMs, shutdown.startMs + HOLIDAY_CAP_HOURS * HOUR)]];
          extended = workingHours(week[0], week[1], [], []) - workingHours(week[0], week[1], [], mine);
        }
      }
      const t = now.getTime();
      const state = !valid ? "error" : t < shutdown.startMs ? "upcoming" : t >= shutdown.endMs ? "over" : "on";
      return { shutdown, info, valid, inWeek, extends: extended, state };
    });
}
