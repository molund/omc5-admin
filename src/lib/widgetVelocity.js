// The velocity on the check-in widget (src/widget/CheckIn.js): what it is, and what it will be with the check-in that's picked.
// It depends on when the step is tapped, with the app closed, so the widget works it out itself. scripts/widget-velocity.mjs bundles
// velocityFrom(), with the app's own calculation (velocity.js), into text that goes to iOS with the widget's layout.
import { toKey } from "./time.js";
import { velocity } from "./velocity.js";

const QUARTER = 15 * 60 * 1000;

// JSON has no Infinity, which is when something in the schedule with no end date ends
const NEVER = "never";
const written = (_, value) => (value === Infinity ? NEVER : value);
const read = (_, value) => (value === NEVER ? Infinity : value);

/** The steps logged and the work schedule, as text for the widget: iOS can't keep the nulls in them. */
export const velocityLog = (entries) =>
  JSON.stringify(
    {
      entries: entries.map(({ key, span, stage, progress }) => ({ key, span, stage, progress })),
      shutdowns: entries.shutdowns,
      nightsOff: entries.nightsOff,
      daysOff: entries.daysOff,
    },
    written,
  );

/**
 * @param {string} log velocityLog()'s text.
 * @param {{ span: number, stage: string, tapped: number }|null} pick The widget's check-in, if any, to count in.
 * @returns {string} Spans a week, to two decimals as everywhere else, or "" when there's nothing to work it out from.
 */
export function velocityFrom(log, pick) {
  const { entries: logged, ...schedule } = JSON.parse(log, read);
  const key = pick && toKey(new Date(Math.round(pick.tapped / QUARTER) * QUARTER));
  const entries = pick
    ? [{ key, span: pick.span, stage: pick.stage, progress: null }, ...logged.filter((e) => e.key !== key)]
    : logged;
  const spans = velocity(Object.assign(entries, schedule))?.spansPerWeek;
  return spans == null ? "" : spans.toFixed(2);
}
