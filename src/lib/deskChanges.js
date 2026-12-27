// A change's half in gantry-cycles.yaml (lib/deskFile.js): the step of the gantry's cycle it reports, and the note to self. A change
// writes both files in one commit: status.yaml through lib/changes.js, gantry-cycles.yaml through this.
//
// What a change can carry for gantry-cycles.yaml:
//   stage: "glued"                the step it reports, tagged at its own time stamp
//   progress: 68                  how far through that step it was, 0 to 99, when recorded (the step slider's second one)
//   noteToSelf: "…"               (move) the note to self at its time stamp
//   memo: { noteKey, text }       (update, blog, follow-up) the note to self of an entry; "" removes it
// A move, update or follow-up has a stage only when one is picked (the picker is off until it is switched on), or when the
// change implies one: "arrived at span" for a new span, "hung" for marking the span hung. A stage picked is never earlier than
// "hung" with the span hung (floorStage). Changes waiting on a device from before may have `stages: [...]` instead, read as the furthest.
import { parseStatus, headerOf } from "./statusFile.js";
import { dropRepeats, formatDesk, moveEntry, parseDesk, removeEntries, replaceStage, setEntry } from "./deskFile.js";
import { applyChange, Conflict, setAhead, setDeskVelocity, setEstimatedArrival, setVelocity } from "./changes.js";
import { arrivals, velocity, velocityHistory } from "./velocity.js";
import { atLeast, floorStage, stageOf } from "./stages.js";
import { parseKey } from "./time.js";
import { WRITES, stampFormat } from "./format.js";

/**
 * The lines a rewrite changed, for the review: a hunk for each run of changed lines, with the line before it, and none for
 * a line that came out the same (a line-by-line diff, the longest run of lines kept in common).
 */
export function diff(oldText, newText) {
  if (oldText === newText) return [];
  const a = oldText.split("\n"),
    b = newText.split("\n");
  // the same lines at the start and the end are left out before the diff
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length,
    endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const x = a.slice(start, endA),
    y = b.slice(start, endB);
  // lcs[i][j]: the most lines x from i and y from j keep in common
  const lcs = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const hunks = [];
  let hunk = null;
  const open = (j) =>
    (hunk ??= hunks[hunks.push({ start: start + j, before: b[start + j - 1] ?? null, removed: [], added: [] }) - 1]);
  let i = 0,
    j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      hunk = null;
      i++;
      j++;
    } else if (j < y.length && (i === x.length || lcs[i][j + 1] >= lcs[i + 1][j])) open(j).added.push(y[j++]);
    else open(j).removed.push(x[i++]);
  }
  return hunks;
}

/**
 * Applies a change's gantry-cycles.yaml half.
 * @param {string} deskText gantry-cycles.yaml as it is.
 * @param {object} change
 * @param {string} statusBefore status.yaml before the change (for the gantry's position before).
 * @returns {{ text: string, hunks: object[] }}
 */
export function applyDeskChange(deskText, change, statusBefore) {
  let entries = parseDesk(deskText);
  const head = headerOf(parseStatus(statusBefore));
  const before = { span: head.span, complete: head.complete };
  const stage = stageOf(change);
  // a completion goes with the step it was recorded for: with a step the rules pushed on instead, it isn't kept
  const progress = (reportedStage) => (reportedStage && reportedStage === stage ? change.progress : undefined);
  const at = (key, span, stage, noteToSelf) =>
    (entries = setEntry(entries, key, { span, stage, progress: progress(stage), noteToSelf }));
  // never earlier than hung once the span is: the picker keeps to it, and this holds for a change made without it. With no
  // step picked, only what the change itself implies is logged: arriving at a new span, or marking the span hung.
  const reported = (after) =>
    stage
      ? atLeast(stage, floorStage(after.complete))
      : after.span !== before.span || (after.complete && !before.complete)
        ? floorStage(after.complete)
        : undefined;
  switch (change.kind) {
    case "move": {
      const after = { span: change.span, complete: change.complete };
      at(
        change.time,
        change.span,
        reported(after),
        typeof change.noteToSelf === "string" ? change.noteToSelf : undefined,
      );
      break;
    }
    case "update": {
      const after = { span: change.span, complete: change.complete };
      at(change.time, change.span, reported(after));
      break;
    }
    case "followup": {
      const after = change.gantry ?? before;
      at(change.time, after.span, reported(after));
      break;
    }
    case "followup-edit":
      entries = moveEntry(entries, change.fuKey, change.time);
      if (stage) entries = replaceStage(entries, change.time, stage, head.span, change.progress);
      break;
    case "followup-delete":
      entries = removeEntries(entries, [change.fuKey]);
      break;
    case "desk-edit":
    case "desk-delete": {
      if (!entries.some((e) => e.key === change.key))
        throw new Conflict(`The record from ${change.key} isn't in gantry-cycles.yaml any more.`);
      if (change.kind === "desk-delete") entries = removeEntries(entries, [change.key]);
      else {
        if (stage) entries = replaceStage(entries, change.key, stage, head.span, change.progress);
        entries = setEntry(entries, change.key, { noteToSelf: change.noteToSelf });
      }
      break;
    }
    case "card-edit": {
      // Edit card: the newest record, moved to its new time stamp, with exactly the span, step, completion and note given
      if (!change.key) break;
      if (!entries.some((e) => e.key === change.key))
        throw new Conflict(`The record from ${change.key} isn't in gantry-cycles.yaml any more.`);
      if (change.time !== change.key && entries.some((e) => e.key === change.time))
        throw new Conflict(`gantry-cycles.yaml already has a record at ${change.time}.`);
      entries = moveEntry(entries, change.key, change.time);
      if (stage) entries = replaceStage(entries, change.time, stage, change.span, change.progress);
      entries = entries.map((e) => (e.key === change.time ? { ...e, span: change.span } : e));
      entries = setEntry(entries, change.time, { noteToSelf: change.noteToSelf });
      break;
    }
    case "blog":
    case "comments":
    case "card-text":
      break;
    case "note-edit":
      if (stage) entries = replaceStage(entries, change.noteKey, stage, head.span, change.progress);
      break;
    case "note-delete": {
      const note = parseStatus(statusBefore).notes.find((n) => n.key === change.noteKey);
      entries = removeEntries(entries, [change.noteKey, ...(note?.followUps.map((f) => f.key) ?? [])]);
      break;
    }
    default:
      throw new Conflict(`Unknown change "${change.kind}".`);
  }
  if (change.memo) at(change.memo.noteKey, undefined, undefined, change.memo.text);
  // a check-in (a move, update or follow-up) clears out the repeats; an edit or delete changes only what it's about
  const checkIn = ["move", "update", "followup"].includes(change.kind);
  const text = formatDesk(checkIn ? dropRepeats(entries) : entries);
  return { text, hunks: diff(deskText, text) };
}

// The velocity and its history are slow to work out, and a form's preview applies its change again on every keystroke, so the
// last ones are kept until something they come from changes: the steps logged, or the schedule. (`current` in the velocity
// also goes by the time now, but the files don't have it.)
let lastFigures = { from: null };
function figuresOf(entries, schedule) {
  const steps = entries.filter((e) => e.span && e.stage).map((e) => [e.key, e.span, e.stage]);
  const from = JSON.stringify([steps, schedule]);
  if (lastFigures.from !== from) lastFigures = { from, v: velocity(entries), history: velocityHistory(entries) };
  return lastFigures;
}

/**
 * Applies a change to both files, and writes the velocity it leaves: into gantry-cycles.yaml with its earlier values, and a copy of
 * the figure into status.yaml.
 * @param {{ status: string, desk: string, schedule?: string }} files `schedule` is shift-schedule.yaml, read for the velocity
 * @returns {{ status: string, desk: string, hunks: object[], deskHunks: object[] }}
 * @throws {Conflict} when the change no longer fits status.yaml.
 */
export function applyBoth(files, change) {
  const s = applyChange(files.status, change, { deskKeys: parseDesk(files.desk).map((e) => e.key) });
  const d = applyDeskChange(files.desk, change, files.status);
  // the velocity with this change's steps in it, and its values at the earlier steps of the past 60 days, at the top of
  // gantry-cycles.yaml (applyDeskChange writes the entries alone, so it's put back), and its copy near the top of status.yaml
  const entries = parseDesk(d.text, files.schedule);
  const { v, history } = figuresOf(entries, files.schedule);
  let desk = setDeskVelocity(d.text, v, history).text;
  // and when the gantry got to the span it's on, if that's an estimate
  const span = entries.find((e) => e.span && e.stage)?.span;
  const arrival = arrivals(entries)[span];
  desk = setEstimatedArrival(desk, arrival?.estimated ? { span, key: arrival.key } : null).text;
  // and the spans ahead built by cranes, for the span the change leaves
  let status = setAhead(setVelocity(s.text, v).text).text;
  // a file the change writes gets the format this build writes it in (lib/format.js), so an older build won't push over it
  if (status !== files.status) status = stampFormat(status, WRITES["status.yaml"]);
  if (desk !== files.desk) desk = stampFormat(desk, WRITES["gantry-cycles.yaml"]);
  // the review's hunks from the files before and after, so a line rewritten the same isn't shown as changed
  return { status, desk, hunks: diff(files.status, status), deskHunks: diff(files.desk, desk) };
}

/**
 * Applies a list of changes in order to both files, skipping (and reporting) any that no longer fit. The schedule
 * (shift-schedule.yaml) is read, never written: it comes back as it went in.
 * @returns {{ status: string, desk: string, schedule: string, results: Map<string, object> }}
 */
export function applyAllBoth(files, changes) {
  const results = new Map();
  const { schedule } = files;
  let { status, desk } = files;
  for (const c of changes) {
    try {
      const r = applyBoth({ status, desk, schedule }, c);
      status = r.status;
      desk = r.desk;
      results.set(c.id, { ok: true, hunks: r.hunks, deskHunks: r.deskHunks });
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
      results.set(c.id, { ok: false, error: e.message });
    }
  }
  return { status, desk, schedule, results };
}

/**
 * The steps a change reports that fall inside an irregular shutdown, for the review to warn about: a step reported during one is
 * counted at its start (lib/velocity.js's countedAt), which is wrong if work had resumed, or if the shutdown is still open and
 * should have been closed first. Only steps the change adds or changes are looked at, and one at the very start of a shutdown is
 * fine: it's already counted there.
 * @param {string} deskBefore gantry-cycles.yaml as it is.
 * @param {string} deskAfter gantry-cycles.yaml with the change in it.
 * @param {string} schedule shift-schedule.yaml, where the shutdowns are.
 * @returns {{ key: string, stage: string, shutdown: object }[]} `shutdown` as lib/shutdowns.js reads it.
 */
export function shutdownsHit(deskBefore, deskAfter, schedule) {
  const was = new Map(parseDesk(deskBefore).map((e) => [e.key, e.stage]));
  const after = parseDesk(deskAfter, schedule);
  const hits = [];
  for (const e of after) {
    if (!e.stage || was.get(e.key) === e.stage) continue;
    const t = parseKey(e.key).getTime();
    for (const shutdown of after.shutdowns)
      if (shutdown.errors.length === 0 && shutdown.startMs < t && t < shutdown.endMs)
        hits.push({ key: e.key, stage: e.stage, shutdown });
  }
  return hits;
}
