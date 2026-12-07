// The Clayton Clipper's velocity, from gantry-cycles.yaml (lib/velocity.js): spans per week, from how far
// the gantry got in the week up to the latest step reported (the window it's from), each stage's share of the cycle, how long the gantry has been on its span, and each step, grouped by span,
// with its time (BC) and the working time from it to the next step: the ones logged, and the ones that
// weren't, estimated the way a missing arrival is, with a bar naming the weekday at each new calendar day and each span's
// steps added up.
// Home shows only the velocity itself, with a way to the Velocity page, which shows it all (`full`).
import { Fragment, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import {
  KNOWN_HOURS,
  loggedTimes,
  shutdownEffects,
  stepsWithEstimates,
  trendOf,
  WINDOW,
  withCalendar,
  WORKING_DAYS_PER_WEEK,
  workingHours,
} from "../lib/velocity.js";
import { parseStatus } from "../lib/statusFile.js";
import { STAGE_LABELS } from "../lib/stages.js";
import { clock, dayOf, parseKey, stamp, toKey, weekdayShort } from "../lib/time.js";
import { HOLIDAY_CAP_HOURS } from "../lib/shutdowns.js";
import { cachedWeather, refreshWeather } from "../services/weather.js";
import { Icon } from "./Icon";
import { Donut } from "./Donut";
import { Body, Button, Label, Panel, Row } from "./ui.js";

// the steps' names in this panel's rows (the log and the stage shares): each names the stage that starts at the step
const SHORT_LABELS = {
  "arrived at span": "Cycle prep",
  "hanging started": "Hanging",
  hung: "Pre-gluing",
  "gluing started": "Gluing",
  glued: "Curing",
  "post-tensioning started": "Post-tensioning",
  "cables down": "Hanger removal",
  "hangers down": "Pause before movement",
  "supports started": "Gantry movement",
};
// the stage a cycle is timed by, in full ("Hanging started to hanging started")
const stageName = (stage) => STAGE_LABELS[stage] ?? stage;

// the stat: a tenth larger than text-lg numbers and text-sm words
const STAT_NUMBER = { fontSize: 19.8, lineHeight: 26 };
const STAT_LABEL = { fontSize: 15.4 };

// a logged stage that ran more than this share longer than expected shows in bold red, more than this share shorter in bold
// blue; expected is its share of a cycle's working time at the velocity, as in the stages chart
const OFF_SHARE = 0.2;

const days = (n) => `${n.toFixed(2)} days`;
const hours = (h) => `${h.toFixed(2)}h`;
// hours as "14h", "2h 45m" or "45m"
const hm = (h) => {
  const m = Math.round(h * 60);
  if (m === 0) return "0h";
  const [hh, mm] = [Math.floor(m / 60), m % 60];
  return hh && mm ? `${hh}h ${mm}m` : hh ? `${hh}h` : `${mm}m`;
};
// a number of hours, whole ones without the decimals
const wholeHours = (h) => (Math.abs(h - Math.round(h)) < 0.01 ? `${Math.round(h)}` : h.toFixed(2));
// shutdown hours: whole ones without the decimals
const gapHours = (h) => `${wholeHours(h)}h`;
// a span's steps added up: each runs to the next, the last to the next span's arrival, or nowhere yet on the newest span
const spanTotal = (steps) => steps.reduce((total, t) => total + (t.stepHours ?? 0), 0);

// the look of the latest check-in's row: its time and its duration column, set like the steps' above it
const looks = (tw) => ({
  checkinRow: tw`pl-3`,
  // a calendar day's bar, between the steps
  dayBar: tw`my-0.5 rounded-sm bg-line px-2`,
  // a marker of the velocity's week (its start, or a day before its end), outlined like the shutdown boxes
  marker: tw`mt-1 rounded-sm border border-dashed border-mute px-2 py-0.5`,
  checkinTime: tw`text-right`,
  // the durations' column: every cell the same width, those of the steps in the velocity's remainder outlined
  duration: tw`w-16 border px-0.5 text-right`,
  durationIn: tw`border-ink`,
  durationOut: tw`border-transparent`,
  durationTotal: tw`font-semibold`,
  // the night-shift-off and day-shift-off lists, ruled off from what's above them
  section: tw`border-t border-line pt-2`,
  // a stretch of nights or days off that can't be counted
  invalid: tw`text-del-ink`,
});

// a night off's night shift starts at 8 p.m., BC time, on its date (lib/velocity.js's NIGHT_SHIFT)
const NIGHT_START_HOURS = 20;
// and a day off's day shift at 7 a.m. (DAY_SHIFT)
const DAY_START_HOURS = 7;

/** What an irregular shutdown does to the week, in a sentence or two. */
function shutdownNote(e, window) {
  const { shutdown, info } = e;
  if (!e.valid) return `Left out: ${shutdown.errors.join("; ")}.`;
  const before = window && shutdown.endMs <= parseKey(window.start).getTime();
  const parts = [];
  if (shutdown.open) parts.push("Open: it has no end or hours yet. Add one when work starts again.");
  else if (e.state === "on") parts.push("In progress.");
  else if (e.state === "upcoming") parts.push("Upcoming.");
  if (info.excused) {
    if (e.extends > 0) {
      const cut =
        shutdown.length > HOLIDAY_CAP_HOURS
          ? ` (excused up to ${HOLIDAY_CAP_HOURS}h of its ${hm(shutdown.length)})`
          : "";
      parts.push(`Extends the week by ${hm(e.extends)}${cut}.`);
    } else if (before) parts.push("Before this week.");
    else parts.push(`It joins the week, up to ${HOLIDAY_CAP_HOURS}h, once a step is logged after it began.`);
  } else if (e.inWeek > 0) parts.push(`${hm(e.inWeek)} of it is in the week. It counts against the pace.`);
  else if (before) parts.push("Before this week.");
  else parts.push("It counts against the pace once it's in the week.");
  if (shutdown.warnings.length) parts.push(`${shutdown.warnings.join("; ")}.`);
  return parts.join(" ");
}

/**
 * @param {object} props
 * @param {boolean} [props.full] Everything, on the Velocity page; otherwise only the velocity, for Home.
 * @param {() => void} [props.onOpen] Opens the Velocity page.
 */
export function VelocityPanel({ full, onOpen }) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  // each day's rain or snow, for its day bar: what's kept on the phone at once, then the latest when it's due
  const [weather, setWeather] = useState(cachedWeather);
  useEffect(() => {
    refreshWeather().then((days) => days && setWeather(days));
  }, []);
  const open = !!full;
  const v = desk.velocity;
  if (!v) return null;
  const all = v.current ? stepsWithEstimates(desk.deskEntries, v.shares) : [];
  // from the span the 168 hours start in, so every span with a part in them is listed whole (the usual WINDOW without a velocity)
  const firstSpan = v.window ? Math.floor(v.window.from) : v.current.span - WINDOW;
  const recent = all.filter((t) => t.span >= firstSpan);
  // the steps under their span, in the same order, each marked if it's the first on its calendar day, with the shutdown
  // hours left out between it and the step before it (the clock time less the working time), for its day bar
  const bySpan = [];
  // each step's shutdown hours and overtime, over all the steps: overtime is a step logged in a shutdown's evening, so it's
  // in the gap before that step, while the rest of the shutdown is in the gap after it; it's carried to the next gap with a
  // shutdown in it
  const gaps = new Map();
  let carried = 0;
  all.forEach((t, i) => {
    const prev = all[i - 1];
    if (prev?.stepHours == null) return;
    const [a, b] = [parseKey(prev.key), parseKey(t.key)];
    // the weekly shutdown's hours in the gap (an irregular one's are shown in a box of its own)
    const shutdown = prev.weeklyGap;
    // the scheduled shutdown in the gap, before a step logged in its evening cut it short
    carried += (b - a) / 3600000 - workingHours(a, b) - shutdown;
    gaps.set(t, { shutdown, overtime: shutdown > 0.01 ? carried : 0 });
    if (shutdown > 0.01) carried = 0;
  });
  // each irregular shutdown, and each stretch of nights off (at its first night's 8 p.m.), in a box above the first step after
  // it began, or at the end when no step has come since
  const effects = shutdownEffects(desk.deskEntries, v);
  const nightsOff = desk.deskEntries.nightsOff ?? [];
  const daysOff = desk.deskEntries.daysOff ?? [];
  const firstAt = recent.length ? parseKey(recent[0].key).getTime() : Infinity;
  const boxesBefore = new Map();
  const boxesAfter = [];
  const boxed = [
    ...effects.filter((e) => e.valid).map((e) => ({ at: e.shutdown.startMs, e })),
    ...nightsOff
      .filter((n) => n.errors.length === 0)
      .map((night) => ({ at: night.startMs + NIGHT_START_HOURS * 3600000, night })),
    ...daysOff
      .filter((d) => d.errors.length === 0)
      .map((day) => ({ at: day.startMs + DAY_START_HOURS * 3600000, day })),
  ].sort((a, b) => a.at - b.at);
  for (const b of boxed.filter((b) => b.at >= firstAt)) {
    const next = recent.find((t) => parseKey(t.key).getTime() > b.at);
    if (next) boxesBefore.set(next, [...(boxesBefore.get(next) ?? []), b]);
    else boxesAfter.push(b);
  }
  const windowNotes = v.window
    ? [
        v.window.extended > 0 &&
          `${hm(168 + v.window.extended)}: the 168 hours, extended by ${hm(v.window.extended)} of holidays`,
        v.window.reported &&
          `the ${clock(v.window.reported)} step is counted at ${clock(v.window.end)}, when ${
            effects.find((e) => e.valid && e.shutdown.startMs === parseKey(v.window.end).getTime())?.shutdown.label ??
            "a shutdown"
          } began`,
      ].filter(Boolean)
    : [];
  // The velocity's week, marked in the steps: its start (the cutoff), and each day before its end, reached back the way the
  // week is (a holiday's day has none). The step the cutoff falls inside is split there, its two parts either side of it.
  const ms = (key) => parseKey(key).getTime();
  const cutoffMs = v.window ? ms(v.window.start) : null;
  const firstIn = cutoffMs == null ? -1 : recent.findIndex((t) => ms(t.key) >= cutoffMs);
  const straddle =
    firstIn > 0 && ms(recent[firstIn].key) > cutoffMs && recent[firstIn - 1].stepHours != null
      ? recent[firstIn - 1]
      : null;
  // its working time up to the cutoff, as stepHours counts it (holidays left out); the rest of it is in the week
  const splitBefore =
    straddle &&
    withCalendar(desk.deskEntries, () =>
      workingHours(parseKey(straddle.key), parseKey(v.window.start), loggedTimes(desk.deskEntries)),
    );
  // The remainder: the part of the velocity after its whole spans (0.24 of 2.24), from the cutoff to where the whole spans
  // start, at the latest step's stage that many spans back. Its steps' durations are outlined and added up in the cutoff's
  // box.
  const whole = v.spansPerWeek != null ? Math.floor(v.spansPerWeek) : null;
  const wholeFrom = whole == null ? null : recent.find((t) => t.span === v.window.span - whole && t.stage === v.stage);
  const hasRemainder = !!wholeFrom && ms(wholeFrom.key) > cutoffMs;
  const inRemainder = (t) => hasRemainder && ms(t.key) >= cutoffMs && ms(t.key) < ms(wholeFrom.key);
  const remainderHours = hasRemainder
    ? (straddle ? straddle.stepHours - splitBefore : 0) +
      recent.filter(inRemainder).reduce((total, t) => total + (t.stepHours ?? 0), 0)
    : 0;
  // what the week ends at: the latest stage, when it was first reported ("gluing started on span 41"), with its own words
  // where the stage's name doesn't read as a moment
  const weekEnd =
    v.window &&
    (v.stage === "arrived at span"
      ? `arrival at span ${v.window.span}`
      : v.stage === "hung"
        ? `hanging completion on span ${v.window.span}`
        : `${stageName(v.stage).toLowerCase()} on span ${v.window.span}`);
  const cutoffMark = v.window && {
    key: v.window.start,
    text: `${clock(v.window.start)}: ${wholeHours(168 + v.window.extended)} hours before ${weekEnd}${
      v.window.extended > 0 ? ` (168 + ${wholeHours(v.window.extended)})` : ""
    }`,
    note: hasRemainder && `${hours(remainderHours)} counted toward the velocity (${(v.spansPerWeek % 1).toFixed(2)})`,
  };
  const marks = v.window
    ? [
        ...(straddle ? [] : [cutoffMark]),
        ...v.window.days.map((key, i) => ({
          key,
          text: `${clock(key)}: ${i + 1} day${i ? "s" : ""} before ${weekEnd}`,
        })),
      ]
    : [];
  // each marker in the gap before the first step at or after it
  const marksBefore = new Map();
  for (const m of marks) {
    const t = recent.find((t) => ms(t.key) >= ms(m.key));
    if (t) marksBefore.set(t, [...(marksBefore.get(t) ?? []), m]);
  }
  let lastDay = null;
  // an irregular shutdown's box, a night off's or a marker, with a day bar of its own when it's on a later day than what's
  // above it
  const between = (item) => {
    const day = dayOf(new Date(item.at));
    const out = { ...item, newDay: day !== lastDay };
    lastDay = day;
    return out;
  };
  for (const t of recent) {
    if (bySpan.at(-1)?.span !== t.span) bySpan.push({ span: t.span, steps: [] });
    const day = dayOf(t.key);
    const boxes = boxesBefore.get(t) ?? [];
    const mine = (marksBefore.get(t) ?? []).sort((a, b) => ms(a.key) - ms(b.key));
    // a marker on the step's own day, after any shutdown in the gap, goes under its day bar (and span heading), above it
    const above = mine.filter((m) => dayOf(m.key) === day && boxes.every((b) => b.at <= ms(m.key)));
    const irregular = [...boxes, ...mine.filter((m) => !above.includes(m)).map((mark) => ({ at: ms(mark.key), mark }))]
      .sort((a, b) => a.at - b.at)
      .map(between);
    const { shutdown = 0, overtime = 0 } = gaps.get(t) ?? {};
    const step = { ...t, newDay: day !== lastDay, shutdown, overtime, irregular, above, boxed: inRemainder(t) };
    lastDay = day;
    if (t === straddle) {
      step.split = {
        before: splitBefore,
        after: t.stepHours - splitBefore,
        newDay: dayOf(v.window.start) !== lastDay,
        boxed: hasRemainder,
      };
      lastDay = dayOf(v.window.start);
    }
    bySpan.at(-1).steps.push(step);
  }
  const after = boxesAfter.map(between);
  // The steps list ends with the latest check-in. Each step is listed once, at the earliest time it was reported, so a
  // check-in repeating the last step (or an earlier one) is left out of the list above; it gets a row of its own at the
  // end, unless the last step is that check-in itself. A row's completion donut is its own report's: a step's is the one
  // recorded with its first report, the check-in's its own.
  const latest = desk.deskEntries
    .filter((e) => e.span && e.stage)
    .reduce((a, b) => (!a || parseKey(b.key) > parseKey(a.key) ? b : a), null);
  const lastStep = bySpan.at(-1)?.steps.at(-1);
  const checkin = latest && lastStep && latest.key !== lastStep.key ? latest : null;
  // its day bar, when it's on a later day than the last thing listed above it
  const checkinNewDay = !!checkin && dayOf(checkin.key) !== lastDay;
  const num = { fontVariant: ["tabular-nums"] };
  // whether the night shift is off now
  const offNow = (list) => list.some((n) => n.errors.length === 0 && n.startMs <= Date.now() && Date.now() < n.endMs);
  const nightOffNow = offNow(nightsOff);
  // whether the day shift is off now, the night shift working alone
  const dayOffNow = !nightOffNow && offNow(daysOff);
  // the two column headings, small enough that "Observed" and "Estimated" fit their columns at large text sizes
  const header = { fontSize: 9, lineHeight: 12 };
  const cycleHours = v.spansPerWeek ? (WORKING_DAYS_PER_WEEK * 24) / v.spansPerWeek : null;
  const expected = Object.fromEntries(v.shares.map((s) => [s.stage, cycleHours && s.share * cycleHours]));
  const offStyle = (t) => {
    if (t.estimated || t.stepHours == null || !expected[t.stage]) return null;
    const over = t.stepHours / expected[t.stage] - 1;
    return over > OFF_SHARE ? tw`font-bold text-del-ink` : over < -OFF_SHARE ? tw`font-bold text-accent` : null;
  };
  // above the span's heading when its first step starts the day, so the day always comes before the span, with the
  // shutdown hours left out since the step before, when there are any, in a box of their own above it: dashed, as time
  // that isn't counted, and free to wrap onto a second line
  // an irregular shutdown in a box of its own, dashed like a gap, with its icon: a holiday's hours aren't counted, any other
  // kind's are
  const shutdownBox = (e, key) => {
    const { shutdown, info } = e;
    const long = !shutdown.open && shutdown.length > HOLIDAY_CAP_HOURS;
    const rule = info.excused
      ? long
        ? `first ${HOLIDAY_CAP_HOURS}h not counted`
        : "not counted"
      : "counts against the pace";
    const state = e.state === "on" ? "in progress, " : e.state === "upcoming" ? "upcoming, " : "";
    return (
      <View
        key={key}
        style={tw`mt-1 flex-row items-center gap-1.5 rounded-sm border border-dashed border-mute px-2 py-0.5`}
      >
        {info.icon && <Icon name={info.icon} size={14} color={colors.mute} />}
        <Body small mute style={[tw`flex-1`, num]}>
          {`${shutdown.label} · ${shutdown.open ? `open since ${clock(shutdown.start)}` : hm(shutdown.length)} · ${state}${rule}`}
        </Body>
      </View>
    );
  };
  // the bar naming a calendar day, with its rain or snow
  const dayLabel = (key) => (
    <View style={[tw`flex-row items-center gap-2`, s.dayBar]}>
      <Body small style={tw`flex-1`}>
        {`${weekdayShort(key)} ${Number(dayOf(key).slice(8))}`}
      </Body>
      {weather[dayOf(key)] && <Icon name={weather[dayOf(key)]} size={14} color={colors.mute} />}
    </View>
  );
  // the weekly shutdown's hours since the step before, when there are any: first in the gap, under the day of the step
  // before it, since the weekly shutdown comes before any irregular one in the same gap
  const gapBox = (t) =>
    t.shutdown > 0.01 && (
      <View style={tw`mt-1 flex-row items-center gap-1.5 rounded-sm border border-dashed border-mute px-2 py-0.5`}>
        <Icon name="calendar" size={14} color={colors.mute} />
        <Body small mute style={[tw`flex-1`, num]}>
          {`${gapHours(t.shutdown)} gap${t.overtime > 0.01 ? ` (${gapHours(t.shutdown + t.overtime)} - ${gapHours(t.overtime)} OT)` : ""} · ${weekdayShort(t.key) === "Sat" ? "no Fri overnight work" : "shutdown not counted"}`}
        </Body>
      </View>
    );
  // a marker of the velocity's week
  const markerBox = (m, key) => (
    <View key={key} style={s.marker}>
      <Body small mute style={num}>
        {m.text}
      </Body>
      {m.note && (
        <Body small mute style={num}>
          {m.note}
        </Body>
      )}
    </View>
  );
  // a stretch of nights off, at its first night's 8 p.m., outlined like a marker: its nights count against the pace
  const nightBox = (n, key) => (
    <View key={key} style={s.marker}>
      <Body small mute style={num}>
        {`Night shift off · ${n.open ? "still going" : `through ${weekdayShort(n.end)} ${Number(n.end.slice(8))}`} · counts against the pace`}
      </Body>
    </View>
  );
  // a stretch of days off, at its first day's 7 a.m., the same way
  const dayBox = (d, key) => (
    <View key={key} style={s.marker}>
      <Body small mute style={num}>
        {`Day shift off · ${d.open ? "still going" : `through ${weekdayShort(d.end)} ${Number(d.end.slice(8))}`} · counts against the pace`}
      </Body>
    </View>
  );
  // the stretches of nights or days off, newest first, under a heading
  const offList = (title, list, unit, what) =>
    list.length > 0 && (
      <View style={[tw`gap-2`, s.section]}>
        <Body small mute>
          {title}
        </Body>
        {[...list]
          .sort((a, b) => (b.startMs || 0) - (a.startMs || 0))
          .map((n, i) => {
            const valid = n.errors.length === 0;
            const when = !valid
              ? null
              : n.open
                ? `From ${stamp(n.start)} · still going`
                : `${stamp(n.start)} to ${stamp(n.end)} · ${n.nights} ${unit}${n.nights === 1 ? "" : "s"}`;
            const note = valid
              ? [`${what} Counts against the pace.`, ...n.warnings].join(" ")
              : `Left out: ${n.errors.join("; ")}.`;
            return (
              <View key={i} style={tw`gap-0.5`}>
                {when && (
                  <Body small style={num}>
                    {when}
                  </Body>
                )}
                <Body small mute={valid} style={valid ? null : s.invalid}>
                  {note}
                </Body>
              </View>
            );
          })}
      </View>
    );
  // an irregular shutdown's box, a night off's, a day off's or a marker, under the day it's on when that's a new one
  const irregularBox = (b, k) => (
    <Fragment key={k}>
      {b.newDay && dayLabel(toKey(new Date(b.at)))}
      {b.e ? shutdownBox(b.e, k) : b.night ? nightBox(b.night, k) : b.day ? dayBox(b.day, k) : markerBox(b.mark, k)}
    </Fragment>
  );
  // a step's row: its name, when it started and how long it ran
  const stepRow = (t, { label, time, duration, off, boxed }) => (
    <View style={tw`flex-row items-baseline gap-2 pl-3`}>
      <View style={tw`flex-1 flex-row items-center gap-2`}>
        <Body small mute={t.estimated} style={off}>
          {label}
          {t.reported ? <Body small mute>{` (reported ${clock(t.reported)})`}</Body> : null}
        </Body>
        {t.progress != null && <Donut percent={t.progress} />}
      </View>
      <Body small mute={t.estimated} numberOfLines={1} style={[tw`text-right`, { minWidth: 56, flexShrink: 0 }, num]}>
        {time}
      </Body>
      <Body small mute={t.estimated} style={[s.duration, boxed ? s.durationIn : s.durationOut, num, off]}>
        {duration}
      </Body>
    </View>
  );
  return (
    <Panel>
      <Label
        right={
          !full &&
          onOpen &&
          (v.window || v.current || recent.length > 0) && <Button kind="link" small title="Debug ›" onPress={onOpen} />
        }
      >
        {full ? "Data and inputs" : "Velocity"}
      </Label>
      {v.spansPerWeek != null ? (
        <View style={tw`gap-0.5`}>
          {/* closed: on one line, or one under the other when it's too narrow, never broken in the middle of a stat;
              opened: always one under the other */}
          <View style={open ? tw`gap-0.5` : tw`flex-row flex-wrap items-baseline gap-x-4`}>
            {[[v.spansPerWeek.toFixed(2), "spans-per-week", "spans/wk"]].map(([shown, key, label]) => {
              // gantry-cycles.yaml has the earlier values (status.yaml did, before Nov. 8, 2026)
              const deskHeader = parseStatus(desk.deskText ?? "").header;
              const t = trendOf(shown, deskHeader[key] ? deskHeader : desk.parsed?.header, key);
              return (
                <Body key={key} style={STAT_LABEL}>
                  <Body style={[tw`font-bold`, STAT_NUMBER]}>{shown}</Body>
                  {/* which way it went since its value before, and (opened) from what */}
                  {t && (
                    <Body mute style={STAT_LABEL}>
                      {` ${t.way === "up" ? "▲" : "▼"}${open ? ` from ${t.from}` : ""}`}
                    </Body>
                  )}{" "}
                  {label}
                </Body>
              );
            })}
          </View>
          {open && (
            <Body small mute>
              {`How far the gantry got in the week (168 hours) up to the latest step reported (${stageName(v.stage).toLowerCase()} on span ${v.window.span}). It allows for the weekly shutdown, Friday and Saturday nights and Sunday's day shift. A statutory holiday extends the week by its hours without gantry work, up to ${HOLIDAY_CAP_HOURS} each; any other irregular shutdown counts against the pace. A step reported during one is counted at its start.${nightsOff.length ? " Nights with the night shift off count against the pace too." : ""}${daysOff.length ? " So do days with the day shift off." : ""}`}
            </Body>
          )}
        </View>
      ) : (
        <Body small mute>
          Not enough steps logged yet for a velocity.
        </Body>
      )}
      {open && v.window && (
        <Row style={tw`flex-nowrap items-start border-t border-line pt-2`}>
          <View style={tw`flex-1 gap-0.5`}>
            <Body small>{`About span ${v.window.from.toFixed(2)} to span ${v.window.to.toFixed(2)}`}</Body>
            <Body small mute>
              {`${stamp(v.window.start)} to ${stamp(v.window.end)}${windowNotes.length ? ` (${windowNotes.join("; ")})` : ""}. The end is where ${stageName(v.stage).toLowerCase()} comes in span ${v.window.span}'s cycle; the start is read off between the steps either side of it.`}
            </Body>
          </View>
          <Body small>{`${(v.window.to - v.window.from).toFixed(2)} spans`}</Body>
        </Row>
      )}
      {open && effects.length > 0 && (
        <View style={tw`gap-2 border-t border-line pt-2`}>
          <Body small mute>
            Irregular shutdowns, newest first
          </Body>
          {effects.map((e, i) => {
            const { shutdown, info } = e;
            const endKey = e.valid && !shutdown.open ? toKey(new Date(shutdown.endMs)) : null;
            const when = !e.valid
              ? null
              : shutdown.open
                ? `${stamp(shutdown.start)} · still going`
                : `${stamp(shutdown.start)} to ${dayOf(shutdown.start) === dayOf(endKey) ? clock(endKey) : stamp(endKey)} · ${hm(shutdown.length)}`;
            return (
              <View key={i} style={tw`flex-row items-start gap-2`}>
                <View style={{ width: 22 }}>
                  {info.icon && e.valid ? <Icon name={info.icon} size={22} color={colors.mute} /> : null}
                </View>
                <View style={tw`flex-1 gap-0.5`}>
                  <Body>
                    {shutdown.label}
                    <Body small mute>{`  ${shutdown.type || "no type"}`}</Body>
                  </Body>
                  {when && (
                    <Body small mute style={num}>
                      {when}
                    </Body>
                  )}
                  <Body small mute={e.valid} style={e.valid ? null : tw`text-del-ink`}>
                    {shutdownNote(e, v.window)}
                  </Body>
                </View>
                <Body small style={[tw`font-semibold`, num]}>
                  {e.valid ? `+${hm(e.extends)}` : "–"}
                </Body>
              </View>
            );
          })}
          <Body small mute>
            Every shutdown is listed. Only holidays extend the week.
          </Body>
        </View>
      )}
      {open &&
        offList("Night shift off, newest first", nightsOff, "night", "No night shift on the shift clock from 8 PM.")}
      {open && offList("Day shift off, newest first", daysOff, "day", "No day shift on the shift clock from 7 AM.")}
      {open && (
        <View style={tw`gap-0.5 border-t border-line pt-2`}>
          <Body small style={tw`font-bold`}>
            One cycle (one span), split by stage
          </Body>
          <Body small mute>
            {v.spansPerWeek
              ? `The percentages add up to one whole cycle: one span, from arriving at it to arriving at the next. The hours add up to ${hours(cycleHours)}, the time one span takes at ${v.spansPerWeek.toFixed(2)} spans a week (the ${hours(WORKING_DAYS_PER_WEEK * 24)} of a week outside the weekend shutdown, divided by that). They're elapsed hours, like the steps below, not shift hours: the crews work ${nightOffNow ? "58 hours a week while the night shift is off" : dayOffNow ? "50 hours a week while the day shift is off" : "108 hours a week, day and night shifts"}.`
              : "The percentages add up to one whole cycle: one span, from arriving at it to arriving at the next."}
          </Body>
          <Body small mute>
            Hourglass: a short pause. Too quick to see on most visits, so its length is set in advance, in shift hours
            {nightOffNow
              ? "(the 7–5 shift alone while the night shift is off, 10 of every 24 hours). Here it shows as elapsed hours, about 2.4 times longer."
              : dayOffNow
                ? "(the 8–6 shift alone while the day shift is off, 10 of every 24 hours). Here it shows as elapsed hours, about 2.4 times longer."
                : "(the 7–5 and 8–6 shifts, 20 of every 24 hours). Here it shows as elapsed hours, about 1.2 times longer."}
          </Body>
          {v.shares.map((s) => (
            <View key={s.stage} style={tw`flex-row items-center gap-2`}>
              {/* a column before the name, so the hourglasses line up */}
              <View style={tw`w-3`}>
                {s.stage in KNOWN_HOURS ? <Icon name="hourglassLine" size={12} color={colors.mute} /> : null}
              </View>
              <Body small style={tw`flex-1`}>
                {SHORT_LABELS[s.stage] ?? STAGE_LABELS[s.stage]}
              </Body>
              <Body small mute style={num}>
                {`${(s.share * 100).toFixed(1)}%`}
              </Body>
              {/* last, as in the steps below: the working time a cycle takes (a week's over the spans per week) */}
              <Body small style={[tw`w-16 text-right`, num]}>
                {v.spansPerWeek ? hours((s.share * WORKING_DAYS_PER_WEEK * 24) / v.spansPerWeek) : "–"}
              </Body>
            </View>
          ))}
          <View style={tw`flex-row items-center gap-2 border-t border-line pt-0.5`}>
            <View style={tw`w-3`} />
            <Body small style={tw`flex-1 font-semibold`}>
              One cycle
            </Body>
            <Body small mute style={num}>
              {`${(v.shares.reduce((t, x) => t + x.share, 0) * 100).toFixed(1)}%`}
            </Body>
            <Body small style={[tw`w-16 text-right font-semibold`, num]}>
              {v.spansPerWeek ? hours(cycleHours) : "–"}
            </Body>
          </View>
        </View>
      )}
      {open && v.current && (
        <Row style={tw`border-t border-line pt-2`}>
          <Body small>{`On span ${v.current.span} since ${stamp(v.current.since)}`}</Body>
          <Body small>{days(v.current.days)}</Body>
        </Row>
      )}
      {open && recent.length > 0 && (
        <View style={tw`gap-1 border-t border-line pt-2`}>
          <Body small mute>
            Steps, with the working time from each to the next (est.: not logged, estimated)
          </Body>
          {/* the same columns as the rows below: when each step started, and how long it ran */}
          <View style={tw`flex-row items-end gap-2 pl-3`}>
            <View style={tw`flex-1`} />
            <Body small mute style={[tw`text-right`, { width: 56, flexShrink: 0 }, header]}>
              Observed Time
            </Body>
            <Body small mute style={[s.duration, s.durationOut, header]}>
              Estimated Duration
            </Body>
          </View>
          {bySpan.map((g) => (
            <View key={g.span} style={tw`gap-0.5 pt-1`}>
              {/* a shutdown before the span's first step comes before its day and heading, so the days stay in order */}
              {gapBox(g.steps[0])}
              {g.steps[0].irregular.map(irregularBox)}
              {g.steps[0].newDay && dayLabel(g.steps[0].key)}
              <Body style={tw`text-lg font-semibold leading-snug`}>{`Span ${g.span}`}</Body>
              {g.steps.map((t, i) => (
                <Fragment key={t.stage}>
                  {i > 0 && gapBox(t)}
                  {i > 0 && t.irregular.map(irregularBox)}
                  {t.newDay && i > 0 && dayLabel(t.key)}
                  {t.above.map((m, k) => markerBox(m, `above${k}`))}
                  {t.split
                    ? stepRow(t, {
                        label: `${SHORT_LABELS[t.stage] ?? STAGE_LABELS[t.stage]} (${hours(t.stepHours)})`,
                        time: t.estimated ? "–" : clock(t.key),
                        duration: hours(t.split.before),
                      })
                    : stepRow(t, {
                        label: SHORT_LABELS[t.stage] ?? STAGE_LABELS[t.stage],
                        time: t.estimated ? "–" : clock(t.key),
                        duration: t.stepHours == null ? "–" : hours(t.stepHours),
                        off: offStyle(t),
                        boxed: t.boxed,
                      })}
                  {/* the step the velocity's week starts in: the cutoff, then the part of it in the week */}
                  {t.split && (
                    <>
                      {t.split.newDay && dayLabel(v.window.start)}
                      {markerBox(cutoffMark)}
                      {stepRow(
                        { ...t, reported: null, progress: null },
                        {
                          label: `${SHORT_LABELS[t.stage] ?? STAGE_LABELS[t.stage]} (${hours(t.stepHours)})`,
                          time: clock(v.window.start),
                          duration: hours(t.split.after),
                          boxed: t.split.boxed,
                        },
                      )}
                    </>
                  )}
                </Fragment>
              ))}
              {g === bySpan.at(-1) && after.map(irregularBox)}
              {g === bySpan.at(-1) && checkin && checkinNewDay && dayLabel(checkin.key)}
              {g === bySpan.at(-1) && checkin && (
                <View style={[tw`flex-row items-baseline gap-2`, s.checkinRow]}>
                  <View style={tw`flex-1 flex-row items-center gap-2`}>
                    <Body small mute>
                      {`${SHORT_LABELS[checkin.stage] ?? STAGE_LABELS[checkin.stage]} (latest check-in)`}
                    </Body>
                    {checkin.progress != null && <Donut percent={checkin.progress} />}
                  </View>
                  <Body small mute numberOfLines={1} style={[s.checkinTime, { minWidth: 56, flexShrink: 0 }, num]}>
                    {clock(checkin.key)}
                  </Body>
                  <Body small mute style={[s.duration, s.durationOut, num]}>
                    –
                  </Body>
                </View>
              )}
              <View style={tw`flex-row items-baseline gap-2 border-t border-line pl-3 pt-0.5`}>
                <Body small style={tw`flex-1 font-semibold`}>
                  {g.steps.at(-1).stepHours == null ? "Total so far" : "Total"}
                </Body>
                <Body small numberOfLines={1} style={[tw`text-right font-semibold`, { flexShrink: 0 }, num]}>
                  {days(spanTotal(g.steps) / 24)}
                </Body>
                <Body small style={[s.duration, s.durationOut, s.durationTotal, num]}>
                  {hours(spanTotal(g.steps))}
                </Body>
              </View>
            </View>
          ))}
        </View>
      )}
    </Panel>
  );
}
