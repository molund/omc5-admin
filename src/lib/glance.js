// What the check-in widget's two companions show, Velocity and Span progress (src/widget/Velocity.js and SpanProgress.js): nothing to
// tap, so it's all worked out here. It goes in the check-in widget's props, as `glance` (lib/checkInWidget.js), and both
// get a copy whenever those change: from the app (platform/widget), a push or a refresh (scripts/widgetPush.swift).
import { STAGES, isNotObserved } from "./stages.js";
import { isDoubleGirder } from "./doubleGirder.js";
import { parseStatus } from "./statusFile.js";
import { clock, parseKey } from "./time.js";
import { velocity } from "./velocity.js";

// how far back the chart goes from its newest point: six weeks, like Trackside's
const CHART_MS = 42 * 24 * 3600 * 1000;
// the most check-ins the large widget has room for
const RECENT = 7;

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
 * @param {object[]} deskEntries The steps logged, newest first (parseDesk).
 * @param {string} desk gantry-cycles.yaml.
 * @param {Array<{ span: number, stage: string }>} steps The gantry's step now, and the ones after it.
 * @param {string} since When the gantry was last checked on, as the check-in widget says it.
 * @param {(stage: string) => string} label A step's name.
 * @returns {object} No nulls in it: iOS can't keep them with the widget.
 */
export function glanceOf({ deskEntries, desk, steps, since, label }) {
  const [{ span, stage }, next] = steps;
  const v = velocity(deskEntries);
  const points = pointsOf(desk, v);
  const [first, last] = [points[0], points.at(-1)];
  const width = last ? last.at - first.at : 0;
  // the span's own steps: a double girder span has only its arrival, and some are left out for in-place casting
  const own = isDoubleGirder(span) ? STAGES.slice(0, 1) : STAGES.filter((s) => !isNotObserved(span, s));
  return {
    span,
    step: label(stage),
    since,
    next: !next ? "" : next.span === span ? label(next.stage) : `Arrival at span ${next.span}`,
    done: own.filter((s) => STAGES.indexOf(s) <= STAGES.indexOf(stage)).length,
    total: own.length,
    recent: deskEntries
      .filter((e) => e.span && e.stage)
      .slice(0, RECENT)
      .map((e) => ({ span: e.span, step: label(e.stage), day: day(e.key), time: clock(e.key) })),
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
