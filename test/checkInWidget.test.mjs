// The check-in widget: the steps it's handed and what becomes of its taps (src/lib/checkInWidget.js), and its layout
// (src/widget/CheckIn.js), run with stand-ins for Expo's components, the way iOS runs it: draw, tap a button by its target,
// and keep what its onPress returns.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { checkInsFrom, stepsAhead, widgetProps } from "../src/lib/checkInWidget.js";
import { applyAllBoth } from "../src/lib/deskChanges.js";
import { parseDesk } from "../src/lib/deskFile.js";
import { STAGES } from "../src/lib/stages.js";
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

test("a tap moves the widget on, and undo takes it back", () => {
  const props = widgetProps({ parsed, deskEntries }, 1);
  const [now, next] = props.steps;
  assert.ok(draw(props).words.includes(`Span ${now.span}`));
  const tapped = tap(props, `log${next.number}`);
  assert.deepEqual([tapped.taps[0].span, tapped.taps[0].stage], [next.span, next.stage]);
  assert.equal(tap(tapped, `log${next.number}`).taps[1].stage, next.stage);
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

test("all nine steps can be picked: the ones passed are the next span's", () => {
  assert.deepEqual(logs(48, "glued"), [49, 49, 49, 49, 48, 48, 48, 48, 48]);
  assert.deepEqual(logs(48, "arrived at span"), Array(9).fill(48));
  assert.deepEqual(logs(48, "supports started"), [49, 49, 49, 49, 49, 49, 49, 49, 48]);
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
  assert.ok(words(49, "hangers down", "systemSmall").includes("Cast"));
  assert.ok(words(50, "post-tensioning started", "systemMedium").includes("Glued"), "span 51's");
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
