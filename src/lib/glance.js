// What the check-in widget's two companions show, Velocity and Span progress (src/widget/Velocity.js and SpanProgress.js): nothing to
// tap, so it's all worked out here. It goes in the check-in widget's props, as `glance` (lib/checkInWidget.js), and both
// get a copy whenever those change: from the app (platform/widget), a push or a refresh (scripts/widgetPush.swift).
import { STAGES, isNotObserved } from "./stages.js";
import { isDoubleGirder } from "./doubleGirder.js";
import { parseStatus } from "./statusFile.js";
import { clock, compareKeys, parseKey } from "./time.js";
import { slugsOf } from "./titles.js";
import { velocity } from "./velocity.js";

// how far back the chart goes from its newest point: six weeks, like Trackside's
const CHART_MS = 42 * 24 * 3600 * 1000;
// the most stages the large widget's log has room for
const LOG = 9;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 19", for a key or a date. */
const day = (key) => `${MONTHS[+key.slice(5, 7) - 1]} ${+key.slice(8, 10)}`;

/**
 * The velocity at each step of the six weeks up to the latest, oldest first: gantry-cycles.yaml's `calculated-chart-data`, with
 * the velocity now as the last one.
 */
function pointsOf(desk, v) {
  if (v?.spansPerWeek == null) return [];
  const newest = parseKey(v.window.end).getTime();
  return (parseStatus(desk ?? "").header["calculated-chart-data"]?.list ?? [])
    .map(({ key, value }) => ({ key, at: parseKey(key).getTime(), value: +value }))
    .filter(({ at, value }) => at < newest && at >= newest - CHART_MS && !isNaN(value))
    .sort((a, b) => a.at - b.at)
    .concat({ key: v.window.end, at: newest, value: +v.spansPerWeek.toFixed(2) });
}

/**
 * Each stage reported, once, at the first check-in that reported it, newest first. `percent` is how far through it that
 * check-in said it was, as on the app's Velocity panel.
 */
function firstReports(deskEntries) {
  const first = new Map();
  for (const e of deskEntries) {
    if (!e.span || !e.stage) continue;
    const id = `${e.span} ${e.stage}`;
    if (!first.has(id) || compareKeys(e.key, first.get(id).key) < 0) first.set(id, e);
  }
  return [...first.values()].sort((a, b) => compareKeys(b.key, a.key));
}
const when = (key) => `${day(key)} ${clock(key)}`;
// left out when there's none, since iOS can't keep a null
const percentOf = (e) => (e?.progress == null ? {} : { percent: e.progress });

/**
 * @param {object} parsed status.yaml (parseStatus).
 * @param {object[]} deskEntries The steps logged, newest first (parseDesk).
 * @param {string} desk gantry-cycles.yaml.
 * @param {Array<{ span: number, stage: string }>} steps The gantry's step now, and the ones after it.
 * @param {(stage: string) => string} label A step's name.
 * @returns {object} No nulls in it: iOS can't keep them with the widget.
 */
export function glanceOf({ parsed, deskEntries, desk, steps, label }) {
  const [{ span, stage }] = steps;
  const v = velocity(deskEntries);
  const points = pointsOf(desk, v);
  const [first, last] = [points[0], points.at(-1)];
  const width = last ? last.at - first.at : 0;
  // the span's own steps: a double girder span has only its arrival, and some are left out for in-place casting
  const own = isDoubleGirder(span) ? STAGES.slice(0, 1) : STAGES.filter((s) => !isNotObserved(span, s));
  const now = (e) => e.span === span && e.stage === stage;
  const reports = firstReports(deskEntries);
  const reported = reports.find(now);
  const latest = parsed?.notes?.[0];
  return {
    span,
    step: label(stage),
    // when it was first reported, and how far through it the latest check-in to say so was
    since: reported ? when(reported.key) : "",
    ...percentOf(deskEntries.find((e) => now(e) && e.progress != null)),
    done: own.filter((s) => STAGES.indexOf(s) <= STAGES.indexOf(stage)).length,
    total: own.length,
    // the stages before it
    log: reports
      .filter((e) => !now(e))
      .slice(0, LOG)
      .map((e) => ({
        span: e.span,
        // "Segments hung", to fit beside its time on the small one
        step: label(e.stage).replace(/^All s/, "S"),
        when: when(e.key),
        ...percentOf(e),
      })),
    // the newest post's slug, whose counts are `stats` (lib/postStats.js)
    post: latest ? (slugsOf(parsed.notes).get(latest.key) ?? "") : "",
    velocity: last ? last.value.toFixed(2) : "",
    was: points.length > 1 ? points.at(-2).value.toFixed(2) : "",
    // across the chart from 0 to 100, by time
    points: points.map(({ at, value }) => ({
      x: width ? +(((at - first.at) / width) * 100).toFixed(1) : 100,
      y: value,
    })),
    from: first ? day(first.key) : "",
    to: last ? day(last.key) : "",
  };
}
