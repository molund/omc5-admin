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
import { STAGES } from "../src/lib/stages.js";
import { replaceChangeIn } from "../src/lib/entries.js";
import { headerOf, parseStatus } from "../src/lib/statusFile.js";
import { parseKey, toKey } from "../src/lib/time.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const files = {
  status: readFileSync(here("fixtures/status.yaml"), "utf8"),
  desk: readFileSync(here("fixtures/gantry-cycles.yaml"), "utf8"),
  schedule: "",
};
const parsed = parseStatus(files.status);
const deskEntries = parseDesk(files.desk);
const head = headerOf(parsed);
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
  assert.deepEqual(names(steps).slice(1, 5), [
    "52 arrived at span",
    "53 arrived at span",
    "54 arrived at span",
    "55 arrived at span",
  ]);
});

test("the steps stop at the end of the route", () => {
  const entries = [{ key: head.updated, span: 104, stage: "supports started" }];
  assert.equal(stepsAhead({ span: 104, complete: true }, entries).length, 1);
});

test("the widget's props have no nulls, which iOS can't keep", () => {
  assert.doesNotMatch(JSON.stringify(widgetProps({ parsed, deskEntries }, 0)), /null/);
});

test("before the app has been opened, the widget has no buttons", () => {
  assert.equal(draw(widget.initialProps).buttons.length, 0);
});

test("a tap logs a step, and undo takes it back", () => {
  const props = widgetProps({ parsed, deskEntries }, 1);
  const [now, next] = props.steps;
  assert.ok(draw(props).words.includes(`Span ${now.span}`));
  const tapped = tap(props, `log${next.number}`);
  assert.deepEqual([tapped.taps[0].span, tapped.taps[0].stage], [next.span, next.stage]);
  assert.ok(draw(tapped, "systemMedium").words.includes("2 to push"));
  assert.deepEqual(tap(tapped, "undo").taps, []);
});

test("a second tap on an old picture finds no button", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const next = `log${props.steps[1].number}`;
  const old = button(props, next).props.target;
  const after = draw(tap(props, next), "systemMedium");
  assert.ok(!after.buttons.some((b) => b.props.target === old));
});

// what each of the nine buttons logs, from a step on a span; null for one with no button
const logs = (span, stage) => {
  const entries = [{ key: head.updated, span, stage }];
  const props = { ...widgetProps({ parsed, deskEntries }, 0), steps: stepsAhead({ span, complete: false }, entries) };
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
    const b = button(props, `log${n}`);
    if (!b) return null;
    const [t] = b.props.onPress().taps;
    assert.equal(STAGES.indexOf(t.stage) + 1, n);
    return t.span;
  });
};

test("the row the gantry is at and the ones after it log on its span, the rest on the next", () => {
  assert.deepEqual(logs(48, "glued"), [49, 49, 49, null, 48, 48, 48, 48, 48]);
  assert.deepEqual(logs(48, "arrived at span"), Array(9).fill(48));
  assert.deepEqual(logs(48, "supports started"), [49, 49, 49, 49, 49, 49, null, null, 48]);
});

test("a step that can't be logged has no button", () => {
  // span 50 has no glued step, and the double girder spans only their arrival
  assert.deepEqual(logs(50, "gluing started"), [51, 51, 51, 50, null, 50, 50, 50, 50]);
  assert.deepEqual(logs(51, "supports started"), [52, null, null, null, null, null, null, null, 51]);
  assert.deepEqual(logs(52, "arrived at span"), [53, ...Array(8).fill(null)]);
  assert.deepEqual(logs(104, "supports started"), [...Array(8).fill(null), 104]);
});

test("a step left out for in-place casting says so", () => {
  const words = (span, stage, family) => {
    const steps = stepsAhead({ span, complete: false }, [{ key: head.updated, span, stage }]);
    return draw({ ...widgetProps({ parsed, deskEntries }, 0), steps }, family).words;
  };
  const before = words(49, "hangers down", "systemMedium");
  assert.equal(before[before.indexOf("Cast in place") - 1], "Span 50");
  assert.ok(!before.includes("Glued"));
  assert.ok(words(50, "gluing started", "systemMedium").includes("Cast in place"));
  assert.ok(words(49, "hangers down", "systemSmall").includes("Cast in\nplace"));
  assert.ok(words(50, "supports started", "systemMedium").includes("Glued"), "span 51's");
  assert.ok(!words(52, "arrived at span", "systemMedium").includes("Cast in place"), "a double girder span");
});

test("a step picked further on becomes a check-in at that step", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const target = props.steps[4];
  const [t] = tap(props, `log${target.number}`).taps;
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
  const targets = (p) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => button(p, `log${n}`)?.props.onPress().taps?.[0]);
  const place = (t) => t && `${t.span} ${t.stage}`;
  const [, one, two] = props.steps;
  const first = tap(props, `log${two.number}`);
  assert.deepEqual(
    targets(first)
      .map(place)
      .filter((_, i) => i + 1 !== two.number),
    targets(props)
      .map(place)
      .filter((_, i) => i + 1 !== two.number),
  );
  // a step before the one picked, too
  const second = tap(first, `log${one.number}`);
  assert.deepEqual(second.taps.map(place), [place(one)]);
  assert.deepEqual(tap(second, "undo").taps, []);
});

test("tapping the logged step again keeps its time", () => {
  const props = widgetProps({ parsed, deskEntries }, 0);
  const tapped = { ...props, taps: [{ ...props.steps[1], step: 1, tapped: 5 }] };
  assert.equal(tap(tapped, `log${props.steps[1].number}`).taps[0].tapped, 5);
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

test("the row the gantry is at comes first, its columns stay, and every button has its span", () => {
  // the labels and what's over them, three to a row
  const rows = (span, stage) => {
    const steps = stepsAhead({ span, complete: false }, [{ key: head.updated, span, stage }]);
    const [, , ...words] = draw({ ...widgetProps({ parsed, deskEntries }, 0), steps }).words;
    return [0, 1, 2].map((n) => words.slice(n * 6, n * 6 + 6).filter((_, i) => i % 2 === 0));
  };
  assert.deepEqual(rows(49, "hangers down"), [
    ["49 ✓", "49", "49"],
    ["50", "50", "50"],
    ["50", "50", "50"],
  ]);
  assert.deepEqual(rows(49, "gluing started"), [
    ["49", "49", "49"],
    ["49", "49", "49"],
    ["50", "50", "50"],
  ]);
  const props = widgetProps({ parsed, deskEntries }, 0);
  const steps = stepsAhead({ span: 49, complete: true }, [{ key: head.updated, span: 49, stage: "hangers down" }]);
  const labels = draw({ ...props, steps })
    .words.slice(2)
    .filter((_, i) => i % 2);
  assert.deepEqual(labels.slice(0, 4), ["Cables\ndown", "Hangers\ndown", "Moving\nsupports", "Arrived\nat span"]);
});

test("the time is beside the span: the last check-in's, or the tap's", () => {
  const props = { ...widgetProps({ parsed, deskEntries }, 0), since: "Thurs 11:15 AM" };
  assert.equal(draw(props).words[1], "Thu 11:15 AM");
  assert.equal(draw(props, "systemMedium").words[1], "Thurs 11:15 AM");
  const tapped = { ...props, taps: [{ ...props.steps[1], step: 1, tapped: Date.parse("2026-12-25T19:33:00-07:00") }] };
  assert.equal(draw(tapped).words[1], "Fri 7:30 PM");
});

test("the step the gantry is at is outlined, and the one that's picked is outlined in blue", () => {
  // the light theme's ink and accent
  const outlines = (props) =>
    Object.fromEntries(
      draw(props).buttons.flatMap((b) => {
        const outline = b.props.children.props.modifiers.find((m) => m?.startsWith("outline "));
        return outline ? [[b.props.target.split(":")[0], outline]] : [];
      }),
    );
  const props = widgetProps({ parsed, deskEntries }, 0);
  const [now, next] = props.steps.map((s) => `log${s.number}`);
  assert.deepEqual(outlines(props), { [now]: "outline #1f2933" });
  const tapped = tap(props, next);
  assert.deepEqual(outlines(tapped), { [now]: "outline #1f2933", [next]: "outline #0b5fa5" });
  assert.deepEqual(outlines(tap(tapped, "undo")), { [now]: "outline #1f2933" });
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
