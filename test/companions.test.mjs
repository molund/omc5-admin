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
import { withStats } from "../src/lib/postStats.js";
import { parseStatus } from "../src/lib/statusFile.js";
import { slugsOf } from "../src/lib/titles.js";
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
  assert.equal(glance.step, props.stages[props.steps[0].number - 1].label);
});

const at = (span, stage, deskEntries = []) =>
  glanceOf({ parsed: { notes: [] }, deskEntries, desk: "", steps: [{ span, stage }], label: (s) => s });

test("a stage is timed by its first report, and listed once, newest first, without the one it's at", () => {
  const entry = (day, span, stage, progress = null) => ({ key: `2026-12-${day}T08:00-07:00`, span, stage, progress });
  const g = at(49, "hangers down", [
    entry(25, 49, "hangers down", 60),
    entry(21, 49, "hangers down", 20),
    entry(19, 49, "gluing started", 90),
    { key: "2026-12-18", span: null, stage: null, progress: null },
    entry(17, 49, "gluing started", 40),
    entry(15, 48, "hangers down"),
  ]);
  assert.deepEqual([g.since, g.percent], ["Dec 21 8:00 AM", 60]);
  assert.deepEqual(g.log, [
    { span: 49, step: "gluing started", when: "Dec 17 8:00 AM", percent: 40 },
    { span: 48, step: "hangers down", when: "Dec 15 8:00 AM" },
  ]);
});

test("the counts are the newest post's", () => {
  const { notes } = parseStatus(files.status);
  assert.equal(glance.post, slugsOf(notes).get(notes[0].key));
  const stats = { slug: glance.post, views: 1, hearts: 2, comments: 3 };
  assert.deepEqual(withStats(glance, stats).stats, stats);
  assert.equal(withStats(glance, { ...stats, slug: "an-older-post" }).stats, undefined);
  assert.equal(withStats(glance, undefined), glance);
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

test("Span progress: a slice a stage, a longer log the bigger it is, and the post's counts once they've come", () => {
  const given = { ...glance, stats: { slug: glance.post, views: 1234, hearts: 7, comments: 0 } };
  const shown = (family, g = given) => draw("SpanProgress", g, family);
  const families = ["systemSmall", "systemMedium", "systemLarge"];
  for (const family of families) {
    const { words, of } = shown(family);
    assert.ok(words.includes(`Span ${glance.span}`) && words.includes(glance.since));
    const [donut] = of("Chart");
    assert.deepEqual([donut.props.type, donut.props.data.length], ["pie", glance.total]);
    assert.equal(donut.props.data.filter((d) => d.color === "#D4600A").length, glance.done);
    assert.deepEqual(words.slice(-3), ["1.2K", "7", "0"]);
    assert.ok(!shown(family, glance).words.includes("Latest post"));
  }
  const rows = (family) => glance.log.filter((e) => shown(family).words.includes(e.when)).length;
  assert.deepEqual(
    families.map(rows),
    [4, 5, 9].map((n) => Math.min(n, glance.log.length)),
  );
  // and the app's donut beside a stage whose report said how far through it was
  const half = { ...given, log: [{ span: 49, step: "Gluing started", when: "Dec 17 6:45 PM", percent: 82 }] };
  const small = shown("systemSmall", half).of("Chart");
  assert.deepEqual(
    small.at(-1).props.data.map((d) => d.y),
    [82, 18],
  );
});

test("before the app has been opened, they say so", () => {
  for (const name of Object.keys(widgets))
    assert.ok(draw(name, widgets[name].initialProps, "systemSmall").words.includes("Open Leash Log once to start."));
});
