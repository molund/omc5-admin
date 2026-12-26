// The check-in widget's rules (src/widget/CheckIn.js draws it, on the Home Screen and in CarPlay). A widget can't run the app's
// code, so the app hands it the steps ahead, worked out with the same rules as the step picker, and the widget only picks from
// them. Its taps wait in the widget until the app is next open, and come back here as ordinary check-ins (kind "move").
import { applyAllBoth, applyBoth } from "./deskChanges.js";
import { commitMessage } from "./changes.js";
import { parseDesk, postedStage } from "./deskFile.js";
import { isDoubleGirder } from "./doubleGirder.js";
import { LAST_SPAN } from "./spans.js";
import { NOT_OBSERVED, STAGES, STAGE_LABELS, isNotObserved, stageFloor } from "./stages.js";
import { headerOf, parseStatus } from "./statusFile.js";
import { clock, compareKeys, dayOf, toKey, weekdayShort } from "./time.js";

const QUARTER = 15 * 60 * 1000;
const HUNG = STAGES.indexOf("hung");

// how many steps the widget gets: over four spans, more than it could need before the app is opened again
const STEPS_AHEAD = 40;

// the labels that are too long for the medium widget's buttons, shorter
const SHORT = { "post-tensioning started": "Post-tensioning", "supports started": "Moving supports" };

// what the small widget's buttons say, a third of its width each
const NAMES = {
  "arrived at span": "Arrived",
  "hanging started": "Hanging",
  hung: "All hung",
  "gluing started": "Gluing",
  glued: "Glued",
  "post-tensioning started": "Tension",
  "cables down": "Cables",
  "hangers down": "Hangers",
  "supports started": "Moving",
};

// the steps left out for in-place casting, as "span:number", so their buttons can say why they're off
const CAST = Object.entries(NOT_OBSERVED).flatMap(([span, stages]) =>
  stages.map((stage) => `${span}:${STAGES.indexOf(stage) + 1}`),
);

/** The step the gantry is at: the furthest posted for its span, and never before hung once it's hung. */
const stageNow = (head, entries) =>
  isDoubleGirder(head.span) ? STAGES[0] : stageFloor(head.complete, postedStage(entries, head.span));

/** The step after one, or null at the end of the route. A double girder span has only its arrival. */
function stepAfter({ span, stage }) {
  let i = STAGES.indexOf(stage) + 1;
  while (i < STAGES.length && isNotObserved(span, STAGES[i])) i++;
  if (!isDoubleGirder(span) && i < STAGES.length) return { span, stage: STAGES[i] };
  return span < LAST_SPAN ? { span: span + 1, stage: STAGES[0] } : null;
}

/**
 * The gantry's step now, then the ones after it.
 * @returns {Array<{ span: number, stage: string, number: number }>} `number` is its place in the cycle, from 1.
 */
export function stepsAhead(head, entries, count = STEPS_AHEAD) {
  const steps = [];
  let step = { span: head.span, stage: stageNow(head, entries) };
  while (step && steps.length < count) {
    steps.push({ ...step, number: STAGES.indexOf(step.stage) + 1 });
    step = stepAfter(step);
  }
  return steps;
}

/**
 * What the widget shows. No nulls in it: iOS can't keep them with the widget.
 * @param {{ parsed: object, deskEntries: object[] }} view The files, with the waiting changes in them.
 * @param {number} waiting How many changes are waiting to be pushed.
 */
export function widgetProps({ parsed, deskEntries }, waiting) {
  const head = headerOf(parsed);
  return {
    steps: stepsAhead(head, deskEntries),
    // the cycle in order, with the widget's words for each step: `name` on the small one, `label` on the medium
    stages: STAGES.map((stage) => ({ name: NAMES[stage], label: SHORT[stage] ?? STAGE_LABELS[stage] })),
    cast: CAST,
    taps: [],
    since: `${weekdayShort(head.updated)} ${clock(head.updated)}`,
    waiting,
  };
}

/**
 * The widget's taps as check-ins, in order, each worked out on top of the one before it.
 * - Two in the same quarter hour have one time stamp, so they're one check-in: the later one.
 * - One the files have already gone past says nothing new, and is left out: a step that was posted from somewhere else since,
 *   or one on a span the gantry has left.
 * @param {{ status: string, desk: string, schedule: string }} files The Leash Log's copy.
 * @param {object[]} changes The changes waiting on it.
 * @param {Array<{ span: number, stage: string, tapped: number }>} taps Oldest first; `tapped` in ms.
 * @returns {Array<{ change: object, message: string }>}
 */
export function checkInsFrom(files, changes, taps) {
  let { status, desk } = applyAllBoth(files, changes);
  const times = taps.map((t) => toKey(new Date(Math.round(t.tapped / QUARTER) * QUARTER)));
  const checkIns = [];
  taps.forEach(({ span, stage }, i) => {
    const time = times[i];
    if (times[i + 1] === time) return;
    const head = headerOf(parseStatus(status));
    const entries = parseDesk(desk, files.schedule);
    const posted = span === head.span && STAGES.indexOf(stage) <= STAGES.indexOf(stageNow(head, entries));
    if (span < head.span || (posted && compareKeys(time, head.updated) <= 0)) return;
    const complete = !isDoubleGirder(span) && STAGES.indexOf(stage) >= HUNG;
    // the card's text stays while it still shows, as on the Check in page
    const day = dayOf(time);
    const showing = !!head.cardText && !!head.cardTextUntil && head.cardTextUntil >= day;
    const change = {
      kind: "move",
      time,
      span,
      complete,
      stage: isDoubleGirder(span) ? STAGES[0] : stageFloor(complete, stage),
      cardText: showing ? head.cardText : "",
      cardTextUntil: showing ? head.cardTextUntil : day,
    };
    checkIns.push({ change, message: commitMessage(change, status) });
    ({ status, desk } = applyBoth({ status, desk, schedule: files.schedule }, change));
  });
  return checkIns;
}
