// The check-in widget: the steps it's handed and what becomes of its taps (src/lib/checkInWidget.js), and its layout
// (src/widget/CheckIn.js), run with stand-ins for Expo's components, the way iOS runs it: draw, tap a button by its target,
// and keep what its onPress returns.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { checkInsFrom, stepsAhead, takeFromWidget, widgetProps, widgetPropsFor } from "../src/lib/checkInWidget.js";
import { applyAllBoth } from "../src/lib/deskChanges.js";
import { parseDesk } from "../src/lib/deskFile.js";
import { replaceChangeIn } from "../src/lib/entries.js";
import { headerOf, parseStatus } from "../src/lib/statusFile.js";
import { dayOf, parseKey, shiftKey, toKey } from "../src/lib/time.js";
import { velocity } from "../src/lib/velocity.js";
import { velocityFrom } from "../src/lib/widgetVelocity.js";
import { LOGO_RATIO, gitHubMark, logo } from "../src/widget/logo.js";
import { velocityCodeFile } from "../scripts/widget-velocity.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const files = {
  status: readFileSync(here("fixtures/status.yaml"), "utf8"),
  desk: readFileSync(here("fixtures/gantry-cycles.yaml"), "utf8"),
  schedule: "",
};
const parsed = parseStatus(files.status);
const deskEntries = parseDesk(files.desk);
const head = headerOf(parsed);
const deskSteps = stepsAhead(head, deskEntries);
const minutesAfter = (n) => parseKey(head.updated).getTime() + n * 60 * 1000;
const names = (steps) => steps.map((s) => `${s.span} ${s.stage}`);

mkdirSync(here("./.out"), { recursive: true });
const stub = here("./stubs/expo-widget-stub.js");
await build({
  entryPoints: [here("../src/widget/CheckIn.js")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: here("./.out/check-in-widget.mjs"),
  loader: { ".js": "jsx" },
  jsx: "automatic",
  alias: { "@expo/ui/swift-ui/modifiers": stub, "@expo/ui/swift-ui": stub, "expo-widgets": stub },
  logLevel: "silent",
});
const { default: widget } = await import(here("./.out/check-in-widget.mjs"));

// iOS has it beside the layout (withVelocity in CheckIn.js)
globalThis.widgetVelocity = { velocityFrom };
globalThis.widgetLogo = { uri: logo, ratio: LOGO_RATIO, gitHub: gitHubMark };

const nodes = (n) => (Array.isArray(n) ? n.flatMap(nodes) : n?.props ? [n, ...nodes(n.props.children)] : []);
const draw = (props, widgetFamily = "systemSmall") => {
  const all = nodes(widget.layout(props, { widgetFamily, colorScheme: "light" }));
  return {
    words: all.filter((n) => n.type === "Text").map((n) => n.props.children),
    buttons: all.filter((n) => n.type === "Button"),
  };
};
const button = (props, name) => draw(props, "systemMedium").buttons.find((b) => b.props.target.startsWith(`${name}:`));
const tap = (props, name) => ({ ...props, ...button(props, name).props.onPress() });
// a step's button, paging on from the first page to the one it's on
const logOf = (s) => `log${s.span}-${s.number}`;
const pageTo = (props, step) => {
  let at = { ...props, row: 0 };
  while (!button(at, logOf(step))) {
    if (!button(at, "on")) return null;
    at = tap(at, "on");
  }
  return at;
};
const pick = (props, step) => tap(pageTo(props, step), logOf(step));

test("the steps ahead start where the gantry is and go on into the next span", () => {
  const steps = stepsAhead({ span: 49, complete: true }, [{ key: head.updated, span: 49, stage: "hangers down" }], 4);
  assert.deepEqual(names(steps), [
    "49 hangers down",
    "49 supports started",
    "50 arrived at span",
    "50 hanging started",
  ]);
});

test("a hung span is at hung at least", () => {
  assert.equal(stepsAhead({ span: 49, complete: true }, [], 1)[0].stage, "hung");
});

test("a span with in-place casting has no glued step", () => {
  const steps = stepsAhead({ span: 50, complete: true }, [{ key: head.updated, span: 50, stage: "gluing started" }], 2);
  assert.deepEqual(names(steps), ["50 gluing started", "50 post-tensioning started"]);
});

test("a double girder span has only its arrival", () => {
  const steps = stepsAhead(
    { span: 51, complete: true },
    [{ key: head.updated, span: 51, stage: "supports started" }],
    5,
  );
  assert.deepEqual(names(steps).slice(1, 5), ["52 arrived at span", "53 arrived at span"]);
});

test("the steps stop at the end of the route", () => {
  const entries = [{ key: head.updated, span: 104, stage: "supports started" }];
  assert.equal(stepsAhead({ span: 104, complete: true }, entries).length, 1);
});

test("the widget's props have no nulls, which iOS can't keep", () => {
  const { log, ...props } = widgetProps({ parsed, deskEntries }, 0);
  assert.equal(typeof log, "string");
  assert.doesNotMatch(JSON.stringify(props), /null/);
});

test("before the app has been opened, the widget has no buttons", () => {
  assert.equal(draw(widget.initialProps).buttons.length, 0);
});

test("a tap logs a step, and undo takes it back", () => {
  const props = widgetProps({ parsed, deskEntries }, 1);
  const [now, next] = props.steps;
  assert.ok(draw(props).words.includes(`Span ${now.span}`));
  const tapped = pick(props, next);
  assert.deepEqual([tapped.taps[0].span, tapped.taps[0].stage], [next.span, next.stage]);
  assert.ok(draw(tapped, "systemMedium").words.includes("2 to push"));
  assert.deepEqual(tap(tapped, "undo").taps, []);
});

test("a second tap on an old picture finds no button", () => {
  const props = pageTo(widgetProps({ parsed, deskEntries }, 0), deskSteps[1]);
  const old = (name) => button(props, name).props.target;
  const gone = (after, target) => !draw(after, "systemMedium").buttons.some((b) => b.props.target === target);
  assert.ok(gone(tap(props, logOf(deskSteps[1])), old(logOf(deskSteps[1]))));
  assert.ok(gone(tap(props, "on"), old("on")));
});

// the widget at a step on a span
const at = (span, stage) => ({
  ...widgetProps({ parsed, deskEntries }, 0),
  steps: stepsAhead({ span, complete: false }, [{ key: head.updated, span, stage }]),
});
const onwards = (props, pages) => (pages ? onwards(tap(props, "on"), pages - 1) : props);
// the grid as it shows: the span over each button, or "-" for a step with no button, three to a row
const grid = (props) => {
  const { words, buttons } = draw(props);
  const spans = words.slice(3).filter((_, i) => i % 2 === 0);
  const names = words.slice(3).filter((_, i) => i % 2);
  const live = new Set(buttons.map((b) => b.props.target.split(":")[0]));
  const cells = spans.map((s, i) => {
    const number = widget.stageNames.indexOf(names[i]) + 1;
    return live.has(`log${s}-${number}`) ? s : `-${s}`;
  });
  return [cells.slice(0, 3).join(" "), cells.slice(3, 6).join(" ")];
};
widget.stageNames = widgetProps({ parsed, deskEntries }, 0).stages.map((s) => s.name);

test("the row the gantry is at comes first, and paging goes on through the spans after it", () => {
  const start = at(48, "hangers down");
  assert.deepEqual(grid(start), ["-48 ✓ 48 48", "49 49 49"]);
  assert.deepEqual(grid(onwards(start, 1)), ["49 49 49", "49 49 49"]);
  assert.deepEqual(grid(onwards(start, 2)), ["50 50 50", "50 -50 50"]);
  // the last page has two rows too, and there's nothing after it
  assert.deepEqual(grid(onwards(start, 3)), ["50 -50 50", "50 50 50"]);
  assert.equal(button(onwards(start, 3), "on"), undefined);
  assert.deepEqual(grid(tap(onwards(start, 3), "back")), grid(onwards(start, 2)));
  assert.equal(button(start, "back"), undefined);
});

test("double girder spans have a row for their arrival, and the pages end with the route", () => {
  const start = at(51, "supports started");
  assert.deepEqual(grid(start), ["-51 ✓ -51 ✓ 51", "52 -52 -52"]);
  assert.deepEqual(grid(onwards(start, 1)), ["52 -52 -52", "53 -53 -53"]);
  const end = at(104, "gluing started");
  assert.deepEqual(grid(end), ["104 104 104", "104 104 104"]);
  assert.equal(button(end, "on"), undefined);
  assert.deepEqual(grid(at(104, "supports started")), ["-104 ✓ -104 ✓ 104", ""]);
  // an odd number of rows: the last page still has two
  const odd = at(104, "arrived at span");
  assert.deepEqual(grid(onwards(odd, 1)), ["104 104 104", "104 104 104"]);
  assert.equal(button(onwards(odd, 1), "on"), undefined);
});

test("every step of three spans can be reached", () => {
  const props = at(47 - 1, "arrived at span");
  assert.equal(Math.max(...props.steps.map((s) => s.span)), 48);
  assert.ok(props.steps.every((s) => pageTo(props, s)));
});

test("a step left out for in-place casting says so", () => {
  const { words } = draw(at(50, "gluing started"), "systemMedium");
  assert.equal(words[words.indexOf("Cast in place") - 1], "Span 50");
  assert.ok(!words.includes("Glued"));
  assert.ok(draw(at(50, "gluing started")).words.includes("Cast in\nplace"));
  assert.ok(draw(at(51, "gluing started"), "systemMedium").words.includes("Glued"));
  assert.ok(!draw(at(52, "arrived at span"), "systemMedium").words.includes("Cast in place"), "a double girder span");
});

test("the page stays when a step is picked or undone, and the app shows the page with the check-in on it", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const far = props.steps.at(-1);
  const picked = pick(props, far);
  assert.ok(picked.row > 0);
  assert.ok(button(picked, logOf(far)));
  assert.equal(tap(picked, "undo").row, picked.row);
  const again = widgetProps({ parsed, deskEntries }, 0, picked.taps[0]);
  assert.equal(again.row, undefined);
  assert.ok(button(again, logOf(far)));
});

test("a step picked further on becomes a check-in at that step", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const target = props.steps[4];
  const [t] = pick(props, target).taps;
  const [{ change }] = checkInsFrom(files, [], [{ ...t, tapped: minutesAfter(60) }]);
  assert.deepEqual([change.span, change.stage], [target.span, target.stage]);
});

test("taps become check-ins on the quarter hour, each on top of the one before", () => {
  const steps = stepsAhead(head, deskEntries);
  const taps = [1, 2].map((n) => ({ ...steps[n], step: n, tapped: minutesAfter(60 * n + 4) }));
  const checkIns = checkInsFrom(files, [], taps);
  assert.deepEqual(
    checkIns.map(({ change: c }) => [c.kind, c.time, c.span, c.stage]),
    [1, 2].map((n) => ["move", toKey(new Date(minutesAfter(60 * n))), steps[n].span, steps[n].stage]),
  );
  assert.ok(checkIns.every((c) => c.message));
  const after = applyAllBoth(
    files,
    checkIns.map((c, i) => ({ ...c.change, id: `t${i}` })),
  );
  assert.equal(headerOf(parseStatus(after.status)).updated, checkIns[1].change.time);
  const logged = parseDesk(after.desk).find((e) => e.key === checkIns[1].change.time);
  assert.deepEqual([logged.span, logged.stage], [steps[2].span, steps[2].stage]);
});

test("two taps in one quarter hour are one check-in, the later step", () => {
  const steps = stepsAhead(head, deskEntries);
  const taps = [1, 2].map((n) => ({ ...steps[n], step: n, tapped: minutesAfter(60 + n) }));
  assert.deepEqual(
    checkInsFrom(files, [], taps).map((c) => c.change.stage),
    [steps[2].stage],
  );
});

test("the same step logged again is a check-in, but not one older than what's posted", () => {
  const [now] = stepsAhead(head, deskEntries);
  assert.equal(checkInsFrom(files, [], [{ ...now, step: 0, tapped: minutesAfter(60) }]).length, 1);
  assert.equal(checkInsFrom(files, [], [{ ...now, step: 0, tapped: minutesAfter(-60) }]).length, 0);
});

test("a tap on a span the gantry has left is dropped", () => {
  const tapOnOld = { span: head.span - 1, stage: "supports started", step: 1, tapped: minutesAfter(60) };
  assert.equal(checkInsFrom(files, [], [tapOnOld]).length, 0);
});

test("the card's text stays while it still shows", () => {
  const status = files.status.replace(/^(updated: .*)$/m, `$1\ncard-text: "Words."\ncard-text-until: 2030-01-02`);
  const { change } = checkInsFrom(
    { ...files, status },
    [],
    [{ ...stepsAhead(head, deskEntries)[1], step: 1, tapped: minutesAfter(60) }],
  )[0];
  assert.deepEqual([change.cardText, change.cardTextUntil], ["Words.", "2030-01-02"]);
});

test("picking another step takes the first one's place, and every button still logs the same step", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const steps = props.steps.slice(0, 9);
  const targets = (p) => steps.map((s) => button(pageTo(p, s), logOf(s)).props.onPress().taps?.[0]);
  const place = (t) => t && `${t.span} ${t.stage}`;
  const [, one, two] = props.steps;
  const first = pick(props, two);
  assert.deepEqual(
    targets(first)
      .map(place)
      .filter((_, i) => i !== 2),
    targets(props)
      .map(place)
      .filter((_, i) => i !== 2),
  );
  // a step before the one picked, too
  const second = pick(first, one);
  assert.deepEqual(second.taps.map(place), [place(one)]);
  assert.deepEqual(tap(second, "undo").taps, []);
});

test("tapping the logged step again keeps its time", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const tapped = { ...props, taps: [{ ...props.steps[1], step: 1, tapped: 5 }] };
  assert.equal(pick(tapped, props.steps[1]).taps[0].tapped, 5);
});

// The app and the widget in turn: `open` is the app coming on screen, which goes on until there's nothing left to take
const desk = () => {
  let ids = 0;
  const d = {
    changes: [],
    sent: [],
    tapped: 0,
    widget: { taps: [], held: 0 },
    open() {
      for (let n = 0; n < 5; n++) {
        const taken = takeFromWidget(files, d.changes, d.sent, d.widget, d.tapped);
        if (!taken) return (d.widget = widgetPropsFor(files, d.changes, d.sent));
        d.tapped = taken.tapped;
        const added = taken.add.map((c) => ({ ...c.change, id: `c${++ids}`, message: c.message }));
        d.changes = [...d.changes.filter((c) => c.id !== taken.drop), ...added];
      }
      assert.fail("the app never stops taking from the widget");
    },
    pick(step, minutes) {
      const at = d.widget.steps[step];
      d.widget = { ...d.widget, taps: [{ step, span: at.span, stage: at.stage, tapped: minutesAfter(minutes) }] };
    },
    undo: () => (d.widget = tap(d.widget, "undo")),
    stages: () => d.changes.map((c) => c.stage),
  };
  d.open();
  return d;
};

test("a check-in the app has taken can still be swapped or undone on the widget", () => {
  const d = desk();
  const { steps } = d.widget;
  d.pick(2, 60);
  d.open();
  assert.deepEqual(d.stages(), [steps[2].stage]);
  assert.deepEqual([d.widget.taps[0].step, d.widget.waiting, d.widget.steps[0]], [2, 0, steps[0]]);
  d.open();
  assert.equal(d.changes.length, 1);
  d.pick(1, 120);
  d.open();
  assert.deepEqual(d.stages(), [steps[1].stage]);
  assert.equal(d.changes[0].time, toKey(new Date(minutesAfter(120))));
  d.undo();
  d.open();
  assert.deepEqual([d.changes, d.widget.taps], [[], []]);
});

test("undoing it leaves the other waiting changes", () => {
  const d = desk();
  d.changes = [{ kind: "card-text", text: "Words.", until: "2030-01-02", id: "other" }];
  d.open();
  d.pick(1, 60);
  d.open();
  assert.equal(d.changes.length, 2);
  d.undo();
  d.open();
  assert.deepEqual(
    d.changes.map((c) => c.id),
    ["other"],
  );
});

test("a check-in in a push under way can't be changed, and a step picked since goes on top", () => {
  const d = desk();
  const { steps } = d.widget;
  d.pick(1, 60);
  d.open();
  // the push starts, and the widget is tapped before the app has shown it
  d.sent = [d.changes[0].id];
  d.undo();
  d.open();
  assert.deepEqual([d.stages(), d.widget.taps], [[steps[1].stage], []]);
  assert.equal(d.widget.steps[0].stage, steps[1].stage);
  d.pick(1, 120);
  d.open();
  assert.deepEqual(d.stages(), [steps[1].stage, steps[2].stage]);
  // the push failed, so its change is waiting again: the widget's is still the later one
  d.sent = [];
  d.undo();
  d.open();
  assert.deepEqual(d.stages(), [steps[1].stage]);
});

test("one that's discarded or edited in the app isn't the widget's any more", () => {
  const d = desk();
  d.pick(1, 60);
  d.open();
  const [c] = d.changes;
  const { id, message, widget: mark, ...edited } = c;
  assert.ok(mark);
  d.changes = replaceChangeIn(d.changes, id, { ...edited, noteToSelf: "Mine." }, message, "");
  d.open();
  assert.deepEqual([d.widget.taps, d.changes.length], [[], 1]);
  d.changes = [c];
  d.open();
  d.changes = [];
  d.open();
  assert.deepEqual([d.widget.taps, d.changes.length], [[], 0]);
});

test("one with something newer saved on top stays, whatever comes and goes after it", () => {
  const d = desk();
  const { steps } = d.widget;
  d.pick(1, 60);
  d.open();
  const [mine] = d.changes;
  const newer = { ...mine, widget: undefined, id: "newer", time: toKey(new Date(minutesAfter(120))), ...steps[2] };
  d.changes = [mine, { ...newer, complete: mine.complete }];
  d.open();
  assert.deepEqual([d.widget.taps, d.changes.length], [[], 2]);
  d.changes = [mine];
  d.open();
  assert.deepEqual([d.widget.taps[0].step, d.changes.length], [1, 1]);
});

test("the time is under the span: the last check-in's, or the tap's", () => {
  const props = { ...widgetProps({ parsed, deskEntries }, 0), since: "Thurs 11:15 AM" };
  assert.ok(draw(props).words.includes("Thu 11:15 AM"));
  assert.ok(draw(props, "systemMedium").words.includes("Thurs 11:15 AM"));
  const tapped = { ...props, taps: [{ ...props.steps[1], step: 1, tapped: Date.parse("2026-12-25T19:33:00-07:00") }] };
  assert.ok(draw(tapped).words.includes("Fri 7:30 PM"));
  // blue while a step is picked, and grey again for what went wrong with a push
  const ink = (given, word) =>
    nodes(widget.layout(given, { widgetFamily: "systemSmall", colorScheme: "light" }))
      .find((n) => n.type === "Text" && n.props.children === word)
      .props.modifiers.find((m) => String(m).startsWith("ink"));
  assert.equal(ink(props, "Thu 11:15 AM"), "ink #5b6670");
  assert.equal(ink(tapped, "Fri 7:30 PM"), "ink #0b5fa5");
  assert.equal(ink({ ...tapped, failed: "No signal, try again" }, "No signal, try again"), "ink #5b6670");
});

test("the step the gantry is at is outlined, and the one that's picked is outlined in blue", () => {
  // the light theme's button-ink and accent; every other button has button-line
  const outlines = (props) =>
    Object.fromEntries(
      draw(props).buttons.flatMap((b) => {
        const outline = b.props.children.props.modifiers.find((m) => m?.startsWith("outline "));
        return outline !== "outline #818b98" ? [[b.props.target.split(":")[0], outline]] : [];
      }),
    );
  const props = at(49, "hangers down");
  const [now, next] = props.steps.map(logOf);
  assert.deepEqual(outlines(props), { [now]: "outline #1f2328" });
  const tapped = tap(props, next);
  assert.deepEqual(outlines(tapped), { [now]: "outline #1f2328", [next]: "outline #0b5fa5" });
  assert.deepEqual(outlines(tap(tapped, "undo")), { [now]: "outline #1f2328" });
  assert.deepEqual(outlines(tap(props, now)), { [now]: "outline #0b5fa5" });
});

test("the step the gantry is at can be checked in at again, and undone", () => {
  const d = desk();
  const [now] = d.widget.steps;
  d.pick(0, 60);
  d.open();
  assert.deepEqual([d.stages(), d.changes[0].time], [[now.stage], toKey(new Date(minutesAfter(60)))]);
  assert.deepEqual([d.widget.taps[0].step, d.widget.steps[0]], [0, now]);
  d.undo();
  d.open();
  assert.deepEqual([d.changes, d.widget.taps], [[], []]);
});

test("Push shows while a step is picked, if the widget may push, and nothing else can be tapped while it goes", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const picked = pick(props, deskSteps[1]);
  assert.ok(!button(picked, "push"), "not allowed in Settings");
  assert.ok(!button({ ...props, push: "yes" }, "push"), "nothing picked");
  assert.ok(draw({ ...picked, push: "app" }, "systemMedium").words.includes("Push in app"));
  assert.ok(!button({ ...picked, push: "app" }, "push"));

  const pushing = tap({ ...picked, push: "yes" }, "push");
  assert.ok(pushing.pushing > 0);
  const { words, buttons } = draw(pushing);
  assert.ok(words.includes("Pushing…"));
  assert.ok(buttons.every((b) => /^(back|on):/.test(b.props.target)));
  // one that never answered
  assert.ok(button({ ...pushing, pushing: Date.now() - 61000 }, "push"));

  // what came of it, until the next tap
  const failed = { ...pushing, pushing: 0, failed: "No signal, try again" };
  assert.ok(draw(failed).words.includes("No signal, try again"));
  assert.equal(tap(failed, "undo").failed, "");
  const done = { ...props, push: "yes", note: "Pushed" };
  assert.ok(draw(done, "systemMedium").words.includes(`Pushed · ${props.since}`));
  assert.equal(pick(done, deskSteps[1]).note, "");
});

test("the span is blue when the picked step is on another one", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const onSpan = props.steps.find((s, i) => i && s.span === props.steps[0].span);
  const beyond = props.steps.find((s) => s.span !== props.steps[0].span);
  const ink = (given, widgetFamily) =>
    nodes(widget.layout(given, { widgetFamily, colorScheme: "light" }))
      .find((n) => n.type === "Text" && /^Span \d+$/.test(n.props.children))
      .props.modifiers.find((m) => String(m).startsWith("ink"));
  for (const family of ["systemSmall", "systemMedium"]) {
    assert.equal(ink(props, family), "ink #1f2933");
    if (onSpan) assert.equal(ink(pick(props, onSpan), family), "ink #1f2933");
    assert.equal(ink(pick(props, beyond), family), "ink #0b5fa5");
  }
});

test("while a step is picked, Push joins the arrows, and Undo is at the top right, in the logo's place on the small one", () => {
  const props = { ...widgetProps({ parsed, deskEntries }, 0), push: "yes" };
  const picked = pick(props, deskSteps[1]);
  const parts = (given, widgetFamily) => {
    const [top, , pager] = [widget.layout(given, { widgetFamily, colorScheme: "dark" }).props.children].flat();
    const names = (part) =>
      nodes(part)
        .filter((n) => n.type === "Button" || n.props.uiImage === logo)
        .map((n) => (n.props.uiImage ? "logo" : n.props.target.split(":")[0]));
    return [names(top), names(pager).at(-1)];
  };
  assert.deepEqual(parts(props, "systemSmall"), [["logo"], "on"]);
  assert.deepEqual(parts(props, "systemMedium"), [["logo"], "on"]);
  assert.deepEqual(parts(picked, "systemSmall"), [["undo"], "push"]);
  assert.deepEqual(parts(picked, "systemMedium"), [["undo", "logo"], "push"]);
  // with GitHub's mark on it, until it's tapped
  const marks = (given) =>
    nodes(widget.layout(given, { widgetFamily: "systemSmall", colorScheme: "dark" })).filter(
      (n) => n.props.uiImage === gitHubMark,
    ).length;
  assert.deepEqual([marks(props), marks(picked), marks({ ...picked, pushing: Date.now() })], [0, 1, 0]);
});

test("the velocity shown is what the app works out once the check-in is in the files", () => {
  // with a shutdown, nights off, and a day shift that's off with no end date
  const before = (days) => dayOf(shiftKey(head.updated, -days * 24 * 60));
  const schedule = `irregular-shutdowns:
  - label: Lightning
    type: weather
    start: ${before(3)}T20:00-07:00
    hours: 10
night-shift-off:
  - start: ${before(20)}
    end: ${before(5)}
day-shift-off:
  - start: ${before(2)}
`;
  assert.notEqual(velocity(parseDesk(files.desk, schedule)).spansPerWeek, velocity(parseDesk(files.desk)).spansPerWeek);
  const props = widgetPropsFor({ ...files, schedule }, [], []);
  const real = (desk) => velocity(parseDesk(desk, schedule)).spansPerWeek.toFixed(2);
  assert.equal(draw(props).words[1], `${real(files.desk)}/wk`);
  for (const step of [0, 1, 2, props.steps.length - 1])
    for (const minutes of [60, 60 * 30, 60 * 100]) {
      const taps = [
        { step, span: props.steps[step].span, stage: props.steps[step].stage, tapped: minutesAfter(minutes) },
      ];
      const { add } = takeFromWidget({ ...files, schedule }, [], [], { taps, held: 0 }, 0);
      const { desk: after } = applyAllBoth({ ...files, schedule }, [{ ...add[0].change, id: "t" }]);
      assert.equal(draw({ ...props, taps }).words[1], `${real(after)}/wk`);
      assert.equal(draw({ ...props, taps }, "systemMedium").words[1], `${real(after)} spans/wk`);
    }
});

test("the widget's copy of the velocity's code is up to date, and gives the same figure on its own", async () => {
  const file = readFileSync(here("../src/widget/velocityCode.js"), "utf8");
  assert.equal(file, await velocityCodeFile(), "run npm run widget-velocity");
  const { velocityCode: code } = await import("../src/widget/velocityCode.js");
  const alone = new Function(`${code}\nreturn widgetVelocity;`)();
  const { log, steps } = widgetProps({ parsed, deskEntries }, 0);
  for (const pick of [null, { ...steps[1], tapped: minutesAfter(60) }])
    assert.equal(alone.velocityFrom(log, pick), velocityFrom(log, pick));
});

test("a push on its way shows its stage, and a tap on it checks again", () => {
  const props = {
    ...widgetPropsFor(files, [], [], true),
    tracking: "c1",
    trackedSince: Date.now(),
    note: "Deploying",
  };
  for (const family of ["systemSmall", "systemMedium"]) {
    const check = draw(props, family).buttons.find((b) => b.props.target.startsWith("check:"));
    assert.match(check.props.children.props.children, /^Deploying · /);
    assert.deepEqual(Object.keys(check.props.onPress()), ["checked"]);
    const live = draw({ ...props, tracking: "", note: "Live" }, family);
    assert.ok(!live.buttons.some((b) => b.props.target.startsWith("check:")));
  }
});

test("with its background gone, as in CarPlay, it uses the full height", () => {
  const props = widgetPropsFor(files, [], [], true);
  const outer = (environment) =>
    widget
      .layout(props, { widgetFamily: "systemSmall", colorScheme: "dark", ...environment })
      .props.modifiers.find((m) => String(m).startsWith("padding"));
  assert.equal(outer({ showsContainerBackground: false }), 'padding {"horizontal":11}');
  assert.equal(outer({ showsContainerBackground: true }), 'padding {"top":9,"bottom":11,"horizontal":11}');
});
