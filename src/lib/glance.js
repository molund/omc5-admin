// What the check-in widget's companion shows, Span progress (src/widget/SpanProgress.js): nothing to tap, so it's all worked
// out here. It goes in the check-in widget's props, as `glance` (lib/checkInWidget.js), and the companion gets a copy
// whenever those change: from the app (platform/widget), a push or a refresh (scripts/widgetPush.swift).
import { STAGES, isNotObserved } from "./stages.js";
import { isDoubleGirder } from "./doubleGirder.js";
import { clock, compareKeys, parseKey, weekdayShort } from "./time.js";
import { slugsOf } from "./titles.js";

// the most stages the large widget's log has room for
const LOG = 9;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 19", for a key or a date. */
const day = (key) => `${MONTHS[+key.slice(5, 7) - 1]} ${+key.slice(8, 10)}`;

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
/** "Mon", three letters for every day. */
const weekday = (key) => weekdayShort(key).slice(0, 3);
const when = (key) => `${day(key)} ${clock(key)}`;
// left out when there's none, since iOS can't keep a null
const percentOf = (e) => (e?.progress == null ? {} : { percent: e.progress });

/**
 * @param {object} parsed status.yaml (parseStatus).
 * @param {object[]} deskEntries The steps logged, newest first (parseDesk).
 * @param {Array<{ span: number, stage: string }>} steps The gantry's step now, and the ones after it.
 * @param {(stage: string) => string} label A step's name.
 * @returns {object} No nulls in it: iOS can't keep them with the widget.
 */
export function glanceOf({ parsed, deskEntries, steps, label }) {
  const [{ span, stage }] = steps;
  // the span's own steps: a double girder span has only its arrival, and some are left out for in-place casting
  const own = isDoubleGirder(span) ? STAGES.slice(0, 1) : STAGES.filter((s) => !isNotObserved(span, s));
  const now = (e) => e.span === span && e.stage === stage;
  const reports = firstReports(deskEntries);
  const reported = reports.find(now);
  const latest = parsed?.notes?.[0];
  return {
    span,
    // the stage it's at, to say how long since: "Gluing since", not "Gluing started since"
    step: label(stage)
      .replace(/^All s/, "S")
      .replace(/ started$/, ""),
    // when it was first reported, and how far through it the latest check-in to say so was
    since: reported ? `${weekday(reported.key)} ${when(reported.key)}` : "",
    // in milliseconds, to say how long ago that is
    ...(reported && { sinceAt: parseKey(reported.key).getTime() }),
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
  };
}
