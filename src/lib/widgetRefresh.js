// The check-in widget catching up with main by itself, with the app closed: iOS runs this whenever it loads the widget again
// (scripts/widgetPush.swift). What the app had waiting goes back on top of main, then what the widget has pushed that's still
// landing, then the step that's picked, so none of them is lost.
import { applyAllBoth } from "./deskChanges.js";
import { checkInsFrom, widgetPropsFor } from "./checkInWidget.js";
import { EMPTY_DESK } from "./deskFile.js";
import { statsFor, withStats } from "./postStats.js";
import { SCHEDULE_FILE } from "./scheduleFile.js";
import { headerOf, parseStatus } from "./statusFile.js";
import { compareKeys } from "./time.js";
import { fileAt, mainCommit } from "../services/mainFiles.js";

// a landing takes a minute or two: one of its own that isn't on main by now failed
const LANDING = 15 * 60 * 1000;
const LOST = "Push didn't land, see app";

/**
 * @param {object} props What the widget has.
 * @returns {Promise<object>} What to change in its props: nothing when main and the latest post's counts haven't moved, or
 *   can't be reached.
 */
export async function refreshed(props) {
  // before the app has first been opened, and while the widget pushes
  if (!props.steps?.length || Date.now() - (props.pushing ?? 0) < 60 * 1000) return {};
  const change = await caughtUp(props);
  const glance = change.glance ?? props.glance;
  if (!glance?.post) return change;
  const stats = await statsFor(glance.post).catch(() => props.glance?.stats);
  const counted = withStats(glance, stats);
  return change.glance || JSON.stringify(counted) !== JSON.stringify(glance) ? { ...change, glance: counted } : change;
}

/** The same, for main alone. */
async function caughtUp(props) {
  let commit, files;
  const pushed = JSON.parse(props.pushed || "[]");
  try {
    commit = await mainCommit();
    if (commit === props.commit && !pushed.length) return {};
    const [status, desk, schedule] = await Promise.all([
      fileAt(commit, "status.yaml"),
      fileAt(commit, "gantry-cycles.yaml"),
      fileAt(commit, SCHEDULE_FILE),
    ]);
    files = { status, desk: desk || EMPTY_DESK, schedule };
  } catch {
    return {};
  }
  const { updated } = headerOf(parseStatus(files.status));
  const landed = (change) => !!change.time && compareKeys(change.time, updated) <= 0;

  const waiting = JSON.parse(props.others || "[]");
  const sent = JSON.parse(props.sent || "[]");
  // the app's own that have landed since, or don't fit main any more
  const fitting = waiting.filter((c) => !(sent.includes(c.id) && landed(c)));
  const { results } = applyAllBoth(files, fitting);
  const others = fitting.filter((c) => results.get(c.id).ok);
  const going = pushed.filter(({ change }) => !landed(change));
  const landing = going
    .filter(({ at }) => Date.now() - at < LANDING)
    .map(({ change }, i) => ({ ...change, id: `landing${i}` }));
  const under = [...others, ...landing];
  const pick = props.taps?.at(-1);
  // gone when main has already gone past it
  const [mine] = pick ? checkInsFrom(files, under, [pick]) : [];
  const next = widgetPropsFor(
    files,
    mine ? [...under, { ...mine.change, id: "picked", widget: pick.tapped }] : under,
    [...sent, ...landing.map((c) => c.id)],
    !!props.push,
  );

  const [was] = props.steps;
  const [now] = next.steps;
  const moved = was.span !== now.span || was.number !== now.number;
  const lost = going.length > landing.length;
  return {
    ...next,
    waiting: others.length,
    // still the app's, as it gave them: what's landing is in `pushed`
    others: JSON.stringify(others),
    sent: JSON.stringify(sent),
    // the app takes a check-in it gave that's gone as undone here, so it's told nothing of one main went past
    held: pick && pick.tapped === props.held && !next.taps.length ? 0 : props.held,
    commit,
    // the rows start somewhere else: back to the first page
    ...(moved && { row: -1 }),
    ...(next.since !== props.since && { note: "" }),
    ...(lost ? { failed: LOST } : props.failed === LOST && { failed: "" }),
  };
}
