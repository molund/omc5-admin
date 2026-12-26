// What the check-in widget's companion shows, Span progress (src/widget/SpanProgress.js), both ways a tap on it
// goes: worked out here. It goes in the check-in widget's props, as `glance` (lib/checkInWidget.js), and the companion gets a copy
// whenever those change: from the app (platform/widget), a push or a refresh (scripts/widgetPush.swift).
import { STAGES, isNotObserved } from "./stages.js";
import { isDoubleGirder } from "./doubleGirder.js";
import { clock, compareKeys, parseKey, weekdayShort } from "./time.js";
import { slugsOf } from "./titles.js";
import { arrivals } from "./velocity.js";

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
const ms = (key) => parseKey(key).getTime();
/** "+1d 2h 15m": how long after another time this is, or before it ("−"), to the nearest quarter hour. */
function offset(key, from) {
  const quarters = Math.round((ms(key) - ms(from)) / 900000);
  const minutes = Math.abs(quarters) * 15;
  const parts = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  const first = Math.max(
    0,
    parts.findIndex((n, i) => n > 0 || i === 2),
  );
  const words = parts.map((n, i) => `${n}${"dhm"[i]}`).slice(first);
  return `${quarters < 0 ? "−" : "+"}${words.join(" ")}`;
}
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
  const row = (time) => (e) => ({
    span: e.span,
    // "Segments hung", to fit beside its time on the small one
    step: label(e.stage).replace(/^All s/, "S"),
    when: time(e),
    ...percentOf(e),
  });
  // the same from the gantry's arrival at the span: every stage in the log, the one it's at too, is timed from that. An arrival
  // that wasn't logged is estimated, as for the velocity, and its time says "~"
  const arrival = arrivals(deskEntries)[span];
  const sinceArrival = ({ key, estimated }) => ({
    step: label(STAGES[0]),
    since: `${weekday(key)} ${day(key)} ${estimated ? "~" : ""}${clock(key)}`,
    sinceAt: ms(key),
    log: reports
      .filter((e) => e.span !== span || e.stage !== STAGES[0])
      .slice(0, LOG)
      .map(row((e) => offset(e.key, key))),
  });
  return {
    span,
    // the stage it's at, to say how long since: "Gluing since", not "Gluing started since"
    step: label(stage)
      .replace(/^All s/, "S")
      .replace(/ started$/, ""),
    // when it was first reported, and how far through it the latest check-in to say so was
    since: reported ? `${weekday(reported.key)} ${when(reported.key)}` : "",
    // in milliseconds, to say how long ago that is
    ...(reported && { sinceAt: ms(reported.key) }),
    ...percentOf(deskEntries.find((e) => now(e) && e.progress != null)),
    done: own.filter((s) => STAGES.indexOf(s) <= STAGES.indexOf(stage)).length,
    total: own.length,
    // the stages before it
    log: reports
      .filter((e) => !now(e))
      .slice(0, LOG)
      .map(row((e) => when(e.key))),
    // what a tap turns it to, if there's an arrival to go by
    ...(arrival && { arrival: sinceArrival(arrival) }),
    // the newest post's slug, whose counts are `stats` (lib/postStats.js)
    post: latest ? (slugsOf(parsed.notes).get(latest.key) ?? "") : "",
  };
}
