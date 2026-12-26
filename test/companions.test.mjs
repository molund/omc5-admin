// The check-in widget's companion, Span progress: what it's given (src/lib/glance.js) and its layout
// (src/widget/SpanProgress.js), run with stand-ins for Expo's components.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { widgetPropsFor } from "../src/lib/checkInWidget.js";
import { glanceOf } from "../src/lib/glance.js";
import { withStats } from "../src/lib/postStats.js";
import { parseStatus } from "../src/lib/statusFile.js";
import { slugsOf } from "../src/lib/titles.js";
import { LOGO_RATIO, logo } from "../src/widget/logo.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const files = {
  status: readFileSync(here("fixtures/status.yaml"), "utf8"),
  desk: readFileSync(here("fixtures/gantry-cycles.yaml"), "utf8"),
  schedule: "",
};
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
// iOS has it beside the layout (withLogo in SpanProgress.js)
globalThis.widgetSiteLogo = { uri: logo, ratio: LOGO_RATIO };
const widgets = { SpanProgress: await layoutOf("SpanProgress") };
/** Everything drawn, in order: the words, and the rest by type. */
function draw(name, given, family, date) {
  const words = [];
  const parts = [];
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (n == null || typeof n !== "object") return;
    parts.push(n);
    if (n.type === "Text") words.push(n.children.join(""));
    else walk(n.children);
  };
  walk(widgets[name].layout(given, { widgetFamily: family, colorScheme: "dark", date }));
  return { words, of: (type) => parts.filter((p) => p.type === type) };
}

test("the companion's part has no nulls, and says where the gantry is as the check-in widget does", () => {
  assert.doesNotMatch(JSON.stringify(glance), /null/);
  assert.equal(glance.span, props.steps[0].span);
});

const at = (span, stage, deskEntries = []) =>
  glanceOf({ parsed: { notes: [] }, deskEntries, steps: [{ span, stage }], label: (s) => s });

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
  assert.deepEqual([g.step, g.since, g.percent], ["hangers down", "Mon Dec 21 8:00 AM", 60]);
  assert.equal(at(49, "gluing started").step, "gluing");
  // and how long ago that was, to the nearest quarter hour, when it's drawn for
  const after = (minutes, family = "systemSmall") => {
    const date = new Date(Date.parse("2026-12-21T08:00-07:00") + minutes * 60 * 1000);
    return draw("SpanProgress", g, family, date).words;
  };
  assert.ok(after(4 * 1440 + 21 * 60 + 9).includes("4d 21h 15m"));
  assert.ok(after(1440 + 9).includes("1d 0h 15m"));
  assert.ok(after(1440 + 9, "systemLarge").includes("1 day 0 hours 15 minutes"));
  assert.ok(after(75).includes("1h 15m"));
  assert.ok(after(3 * 60 + 53).includes("4h 0m"));
  assert.ok(after(7).includes("0m"));
  assert.deepEqual(g.log, [
    { span: 49, step: "gluing started", when: "Dec 17 8:00 AM", percent: 40 },
    { span: 48, step: "hangers down", when: "Dec 15 8:00 AM" },
  ]);
});

test("a tap turns it to the arrival at the span, with the whole log timed from that, and back", () => {
  const entry = (time, span, stage) => ({ key: `2026-12-${time}-07:00`, span, stage, progress: null });
  const steps = [
    entry("19T08:00", 49, "gluing started"),
    entry("17T18:30", 49, "hung"),
    entry("17T07:00", 49, "arrived at span"),
    entry("16T09:00", 48, "supports started"),
  ];
  const g = at(49, "gluing started", steps);
  assert.equal(g.arrival.since, "Thu Dec 17 7:00 AM");
  assert.deepEqual(
    g.arrival.log.map((e) => [e.span, e.step, e.when]),
    [
      [49, "gluing started", "+2d 1h 0m"],
      [49, "hung", "+11h 30m"],
      [48, "supports started", "−22h 0m"],
    ],
  );
  const date = new Date("2026-12-20T07:00-07:00");
  for (const family of ["systemSmall", "systemMedium", "systemLarge"]) {
    const tap = (p) => ({ ...p, ...draw("SpanProgress", p, family, date).of("Button")[0].props.onPress() });
    const words = (p) => draw("SpanProgress", p, family, date).words;
    const turned = tap(g);
    assert.ok(words(g).includes("49 gluing since") && words(g).includes("Dec 17 6:30 PM"));
    assert.ok(words(turned).includes("On span 49 since") && words(turned).includes("+11h 30m"));
    assert.ok(words(turned).some((w) => /^3(d 0h 0m| days 0 hours 0 minutes)$/.test(w)));
    assert.deepEqual(words(tap(turned)), words(g));
  }
  // and it's the same way in while the arrival is the stage it's at
  const arrived = at(49, "arrived at span", steps.slice(2));
  assert.ok(draw("SpanProgress", arrived, "systemSmall", date).words.includes("On span 49 since"));
  // an arrival that wasn't logged is estimated, and with nothing to estimate it from there's nothing to tap
  assert.match(at(49, "gluing started", steps.toSpliced(2, 1)).arrival.since, / ~\d/);
  const alone = at(49, "gluing started", steps.slice(0, 1));
  assert.ok(!alone.arrival && !draw("SpanProgress", alone, "systemSmall").of("Button").length);
});

test("the counts are the newest post's", () => {
  const { notes } = parseStatus(files.status);
  assert.equal(glance.post, slugsOf(notes).get(notes[0].key));
  const stats = { slug: glance.post, views: 1, hearts: 2, comments: 3 };
  assert.deepEqual(withStats(glance, stats).stats, stats);
  assert.equal(withStats(glance, { ...stats, slug: "an-older-post" }).stats, undefined);
  assert.equal(withStats(glance, undefined), glance);
});

test("a double girder span has one step, and one with in-place casting leaves that step out", () => {
  assert.deepEqual([at(52, "arrived at span").done, at(52, "arrived at span").total], [1, 1]);
  assert.deepEqual([at(49, "hangers down").done, at(49, "hangers down").total], [8, 9]);
  assert.deepEqual([at(50, "gluing started").done, at(50, "gluing started").total], [4, 8]);
});

test("Span progress: a slice a stage, a longer log the bigger it is, and the post's counts once they've come", () => {
  const given = { ...glance, stats: { slug: glance.post, views: 1234, hearts: 7, comments: 0 } };
  const shown = (family, g = given) => draw("SpanProgress", g, family);
  const families = ["systemSmall", "systemMedium", "systemLarge"];
  for (const family of families) {
    const { words, of } = shown(family);
    const [day, time] = [glance.since.split(" ").slice(0, 3).join(" "), glance.since.split(" ").slice(3).join(" ")];
    assert.ok(words.includes(day) && words.includes(time));
    assert.ok(words.includes(`${glance.span} ${glance.step} since`));
    // and each row of the log has its span
    for (const e of glance.log.filter((e) => words.includes(e.when)))
      assert.deepEqual(words.slice(words.indexOf(e.when) - 2, words.indexOf(e.when)), [String(e.span), e.step]);
    const [donut] = of("Chart");
    assert.deepEqual([donut.props.type, donut.props.data.length], ["pie", glance.total]);
    assert.equal(donut.props.data.filter((d) => d.color === "#8473a8").length, glance.done);
    assert.deepEqual(words.slice(-3), ["1.2K", "7", "0"]);
    // the logo's there before the counts are
    for (const g of [given, glance])
      assert.equal(
        shown(family, g)
          .of("Image")
          .filter((i) => i.props.uiImage === logo).length,
        1,
      );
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

test("before the app has been opened, it says so", () => {
  for (const name of Object.keys(widgets))
    assert.ok(draw(name, widgets[name].initialProps, "systemSmall").words.includes("Open Leash Log once to start."));
});
