// The check-in widget's companions, Velocity and Span progress: what they're given (src/lib/glance.js) and their layouts
// (src/widget/Velocity.js and SpanProgress.js), run with stand-ins for Expo's components.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { setDeskVelocity } from "../src/lib/changes.js";
import { widgetPropsFor } from "../src/lib/checkInWidget.js";
import { parseDesk } from "../src/lib/deskFile.js";
import { glanceOf } from "../src/lib/glance.js";
import { velocity, velocityHistory } from "../src/lib/velocity.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const files = {
  status: readFileSync(here("fixtures/status.yaml"), "utf8"),
  desk: readFileSync(here("fixtures/gantry-cycles.yaml"), "utf8"),
  schedule: "",
};
// the fixture is from before the file kept the velocity's earlier values, so they're written in it as a push would
const logged = parseDesk(files.desk);
files.desk = setDeskVelocity(files.desk, velocity(logged), velocityHistory(logged)).text;
const props = widgetPropsFor(files, [], []);
const { glance } = props;

const stub = here("./stubs/expo-widget-stub.js");
mkdirSync(here("./.out"), { recursive: true });
const layoutOf = async (name) => {
  const outfile = here(`./.out/${name}.mjs`);
  await build({
    entryPoints: [here(`../src/widget/${name}.js`)],
    outfile,
    bundle: true,
    format: "esm",
    jsx: "transform",
    jsxFactory: "h",
    banner: { js: "const h = (type, props, ...children) => ({ type, props: props ?? {}, children });" },
    loader: { ".js": "jsx" },
    alias: { "@expo/ui/swift-ui/modifiers": stub, "@expo/ui/swift-ui": stub, "expo-widgets": stub },
    logLevel: "silent",
  });
  return (await import(outfile)).default;
};
const widgets = { Velocity: await layoutOf("Velocity"), SpanProgress: await layoutOf("SpanProgress") };
/** Everything drawn, in order: the words, and the rest by type. */
function draw(name, given, family) {
  const words = [];
  const parts = [];
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (n == null || typeof n !== "object") return;
    parts.push(n);
    if (n.type === "Text") words.push(n.children.join(""));
    else walk(n.children);
  };
  walk(widgets[name].layout(given, { widgetFamily: family, colorScheme: "dark" }));
  return { words, of: (type) => parts.filter((p) => p.type === type) };
}

test("the companions' part has no nulls, and says where the gantry is as the check-in widget does", () => {
  assert.doesNotMatch(JSON.stringify(glance), /null/);
  assert.equal(glance.span, props.steps[0].span);
  assert.equal(glance.since, props.since);
  assert.equal(glance.step, props.stages[props.steps[0].number - 1].label);
});

test("the chart is six weeks at most, in order, and ends at the velocity now", () => {
  const xs = glance.points.map((p) => p.x);
  assert.deepEqual(
    xs,
    xs.toSorted((a, b) => a - b),
  );
  assert.deepEqual([xs[0], xs.at(-1)], [0, 100]);
  const now = velocity(parseDesk(files.desk)).spansPerWeek.toFixed(2);
  assert.deepEqual([glance.velocity, glance.points.at(-1).y], [now, +now]);
});

test("a double girder span has one step, and one with in-place casting leaves that step out", () => {
  const at = (span, stage) =>
    glanceOf({ deskEntries: [], desk: "", steps: [{ span, stage }], since: "", label: (s) => s });
  assert.deepEqual([at(52, "arrived at span").done, at(52, "arrived at span").total], [1, 1]);
  assert.deepEqual([at(49, "hangers down").done, at(49, "hangers down").total], [8, 9]);
  assert.deepEqual([at(50, "gluing started").done, at(50, "gluing started").total], [4, 8]);
  // and with nothing logged there's no velocity to show
  assert.deepEqual([at(49, "hung").velocity, at(49, "hung").points], ["", []]);
});

test("Velocity: the figure and its chart, on both sizes", () => {
  for (const family of ["systemSmall", "systemMedium"]) {
    const { words, of } = draw("Velocity", glance, family);
    assert.ok(words.includes(glance.velocity) && words.includes("spans a week"));
    const charts = of("Chart");
    assert.deepEqual(
      charts.map((c) => c.props.type),
      ["area", "line", "point"],
    );
    // the dot is on the last point alone
    const dots = charts[2].props.data.map((p) => p.color !== "#00000000");
    assert.deepEqual([dots.filter(Boolean).length, dots.at(-1)], [1, true]);
  }
});

test("Span progress: a block a step, and more check-ins the bigger it is", () => {
  const shown = (family) => draw("SpanProgress", glance, family);
  for (const family of ["systemSmall", "systemMedium", "systemLarge"]) {
    assert.ok(shown(family).words.includes(`Span ${glance.span}`));
    assert.equal(shown(family).of("RoundedRectangle").length, glance.total);
  }
  const rows = (family) => shown(family).words.filter((w) => /^[A-Z][a-z]{2} \d+, /.test(w)).length;
  assert.deepEqual(["systemSmall", "systemMedium", "systemLarge"].map(rows), [0, 3, 7]);
});

test("before the app has been opened, they say so", () => {
  for (const name of Object.keys(widgets))
    assert.ok(draw(name, widgets[name].initialProps, "systemSmall").words.includes("Open Leash Log once to start."));
});
