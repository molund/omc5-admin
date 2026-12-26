// The check-in widget's rules (src/widget/CheckIn.js draws it, on the Home Screen and in CarPlay). A widget can't run the app's
// code, so the app hands it the steps ahead, worked out with the same rules as the step picker, and the widget only picks from
// them. Its check-in waits in the widget until the app is next open, and comes back here as an ordinary one (kind "move"), marked
// with its tap's time (`widget`). Until that's pushed, the widget still holds it, and can swap it for another step or undo it.
import { applyAllBoth, applyBoth } from "./deskChanges.js";
import { commitMessage } from "./changes.js";
import { parseDesk, postedStage } from "./deskFile.js";
import { isDoubleGirder } from "./doubleGirder.js";
import { glanceOf } from "./glance.js";
import { LAST_SPAN } from "./spans.js";
import { NOT_OBSERVED, STAGES, STAGE_LABELS, isNotObserved, stageFloor } from "./stages.js";
import { headerOf, parseStatus } from "./statusFile.js";
import { clock, compareKeys, dayOf, toKey, weekdayShort } from "./time.js";
import { velocityLog } from "./widgetVelocity.js";

const QUARTER = 15 * 60 * 1000;
const HUNG = STAGES.indexOf("hung");

// how far the widget can be paged ahead: three spans, the gantry's and the two after it
const SPANS_AHEAD = 2;

// the labels that are too long for the medium widget's buttons, shorter
const SHORT = { "post-tensioning started": "Post-tensioning", "supports started": "Moving supports" };

// what the small widget's buttons say, on two lines, a third of its width each
const NAMES = {
  "arrived at span": "Arrived\nat span",
  "hanging started": "Hanging\nstarted",
  hung: "Segments\nhung",
  "gluing started": "Gluing\nstarted",
  glued: "Glued",
  "post-tensioning started": "Post-\ntensioning",
  "cables down": "Cables\ndown",
  "hangers down": "Hangers\ndown",
  "supports started": "Moving\nsupports",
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
export function stepsAhead(head, entries, count = Infinity) {
  const steps = [];
  let step = { span: head.span, stage: stageNow(head, entries) };
  while (step && step.span <= head.span + SPANS_AHEAD && steps.length < count) {
    steps.push({ ...step, number: STAGES.indexOf(step.stage) + 1 });
    step = stepAfter(step);
  }
  return steps;
}

/**
 * What the widget shows. No nulls in it: iOS can't keep them with the widget.
 * @param {{ parsed: object, deskEntries: object[], desk: string }} view The files (`desk` is gantry-cycles.yaml's text), with the waiting changes in them, but not the pick.
 * @param {number} waiting How many changes are waiting to be pushed, without the pick.
 * @param {{ step: number, span: number, stage: string, tapped: number }} [pick] The check-in the widget can still change.
 */
export function widgetProps({ parsed, deskEntries, desk }, waiting, pick) {
  const head = headerOf(parsed);
  const steps = stepsAhead(head, deskEntries);
  const label = (stage) => SHORT[stage] ?? STAGE_LABELS[stage];
  const since = `${weekdayShort(head.updated)} ${clock(head.updated)}`;
  return {
    steps,
    // the cycle in order, with the widget's words for each step: `name` on the small one, `label` on the medium
    stages: STAGES.map((stage) => ({ name: NAMES[stage], label: label(stage) })),
    cast: CAST,
    taps: pick ? [pick] : [],
    // the check-in it was given: once it isn't in `taps` any more, it was swapped or undone on the widget
    held: pick ? pick.tapped : 0,
    since,
    // what the velocity is worked out from, on the widget
    log: velocityLog(deskEntries),
    // what its companions show
    glance: glanceOf({ parsed, deskEntries, desk, steps, label }),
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

/**
 * What the widget shows for the files and the waiting changes. The check-in made on it last stays its to change until it's
 * pushed, as long as nothing newer has been saved on top of it. One edited in the app isn't the widget's any more (its mark
 * goes: replaceChangeIn).
 * @param {{ status: string, desk: string, schedule: string }} files The Leash Log's copy.
 * @param {object[]} changes The changes waiting on it.
 * @param {string[]} sent The ids of the changes in a push that's under way.
 * @param {boolean} [canPush] Whether it may push without Face ID (Settings). Its `push` is then "yes", or "app" while something
 *   else has to be pushed from the app first; "" when it may not.
 */
export function widgetPropsFor(files, changes, sent, canPush = false) {
  // it pushes its own check-in alone, so not while something waiting in the app says where the gantry is: that goes first
  const headWith = (cs) => {
    const { span, complete, updated } = headerOf(parseStatus(applyAllBoth(files, cs).status));
    return `${span} ${complete} ${updated}`;
  };
  const push = (others) =>
    !canPush ? "" : headWith(others) === headWith(others.filter((c) => sent.includes(c.id))) ? "yes" : "app";
  // what's waiting in the app, for the widget to put on top of main when it refreshes itself (lib/widgetRefresh.js), as text,
  // since iOS can't keep the nulls in it. `widget` marks only the check-in it can change, which is in `taps`
  const kept = (others) => ({
    others: JSON.stringify(others.map(({ widget, ...c }) => c)),
    sent: JSON.stringify(sent),
  });
  const viewWith = (cs) => {
    const { status, desk } = applyAllBoth(files, cs);
    return { parsed: parseStatus(status), deskEntries: parseDesk(desk, files.schedule), desk };
  };
  const mine = changes.findLast((c) => c.widget && !sent.includes(c.id));
  if (mine) {
    const others = changes.filter((c) => c !== mine);
    const view = viewWith(others);
    const head = headerOf(view.parsed);
    const step = stepsAhead(head, view.deskEntries).findIndex((s) => s.span === mine.span && s.stage === mine.stage);
    if (step >= 0 && compareKeys(mine.time, head.updated) >= 0)
      return {
        ...widgetProps(view, others.length, { step, span: mine.span, stage: mine.stage, tapped: mine.widget }),
        push: push(others),
        ...kept(others),
      };
  }
  return { ...widgetProps(viewWith(changes), changes.length), push: push(changes), ...kept(changes) };
}

/**
 * What was done on the widget since the app last looked, as what to do to the waiting changes; null when there's nothing.
 * A check-in that's in a push under way stays: it's too late to change, so a step picked since goes on top of it.
 * @param {{ status: string, desk: string, schedule: string }} files
 * @param {object[]} changes
 * @param {string[]} sent As for widgetPropsFor.
 * @param {{ taps: object[], held: number }} kept What the widget has.
 * @param {number} tapped The last tap taken.
 * @returns {{ drop: string|null, add: Array<{ change: object, message: string }>, tapped: number }|null}
 */
export function takeFromWidget(files, changes, sent, { taps, held }, tapped) {
  const gone = held && !taps.some((t) => t.tapped === held) ? changes.find((c) => c.widget === held) : null;
  const drop = gone && !sent.includes(gone.id) ? gone.id : null;
  const fresh = taps.filter((t) => t.tapped > tapped);
  if (!drop && !fresh.length) return null;
  const rest = changes.filter((c) => c.id !== drop);
  const last = fresh.at(-1)?.tapped ?? tapped;
  const add = checkInsFrom(files, rest, fresh).map(({ change, message }) => ({
    change: { ...change, widget: last },
    message,
  }));
  return { drop, add, tapped: last };
}

/**
 * What the widget pushed since the app last looked (lib/widgetPush.js), as what to do to the waiting changes, so that the app
 * follows it like a push of its own; null when there's nothing. One that's already in the files has landed.
 * @param {{ status: string, desk: string, schedule: string }} files
 * @param {object[]} changes
 * @param {string} pushed The widget's `pushed`.
 * @param {number} seen The last push taken.
 * @returns {{ drop: string[], add: Array<{ change: object, message: string }>, head: string, at: number }|null}
 */
export function pushedFromWidget(files, changes, pushed, seen) {
  const fresh = JSON.parse(pushed || "[]").filter((p) => p.at > seen);
  if (!fresh.length) return null;
  const { head, at } = fresh.at(-1);
  // the app may have had the check-in waiting too
  const drop = changes.filter((c) => c.widget && fresh.some((p) => p.tapped === c.widget)).map((c) => c.id);
  const add = fresh
    .filter(({ change, tapped }) => checkInsFrom(files, [], [{ ...change, tapped }]).length)
    .map(({ change, message, tapped }) => ({ change: { ...change, widget: tapped }, message }));
  return { drop, add, head, at };
}
