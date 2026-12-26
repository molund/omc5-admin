// The check-in widget's own push (src/lib/widgetPush.js) and refresh from main (src/lib/widgetRefresh.js), as the text that goes into its native code, run as iOS runs it: in a
// context with nothing of a browser's or Node's, its requests answered by a fake GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { build } from "esbuild";
import { checkInsFrom, pushedFromWidget, takeFromWidget, widgetPropsFor } from "../src/lib/checkInWidget.js";
import { applyBoth } from "../src/lib/deskChanges.js";
import { headerOf, parseStatus } from "../src/lib/statusFile.js";
import { parseKey } from "../src/lib/time.js";
import { pushCode, withPush, withRefresh, withWidgets, withoutWidgets } from "../scripts/widget-push.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const files = {
  status: readFileSync(here("fixtures/status.yaml"), "utf8"),
  desk: readFileSync(here("fixtures/gantry-cycles.yaml"), "utf8"),
  schedule: "",
};
const head = headerOf(parseStatus(files.status));
const code = await pushCode();
// it reads desk.config.json, which only a bundler imports as it's written
const track = await build({
  entryPoints: [here("../src/lib/widgetTrack.js")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { trackingOf } = await import(`data:text/javascript,${encodeURIComponent(track.outputFiles[0].text)}`);

/** Calls the bundle's `run` or `refresh`, as the native code does, and gives what it answers. */
async function call(name, props, token, send) {
  const context = vm.createContext({});
  vm.runInContext(code, context);
  return JSON.parse(
    await new Promise((d) => {
      Object.assign(context, { p: JSON.stringify(props), t: token, s: send, d });
      vm.runInContext(`leashLogPush.${name}(p, t, s, d)`, context);
    }),
  );
}

/** The widget with a step picked, `ahead` of the gantry's, two hours after the last check-in. */
const picked = (ahead = 1, from = files) => {
  const props = widgetPropsFor(from, [], [], true);
  const { span, stage } = props.steps[ahead];
  const tapped = parseKey(headerOf(parseStatus(from.status)).updated).getTime() + 2 * 60 * 60 * 1000;
  return { ...props, taps: [{ step: ahead, span, stage, tapped }], pushing: 1 };
};

/** A fake GitHub. `runs` are the desk branch's; `down` is no signal. */
function gitHub({ desk = null, runs = [], down = false, status = 200 } = {}) {
  const trees = new Map([["main1", { ...files }]]);
  const refs = { main: "main1", desk };
  const parents = {};
  const calls = [];
  const names = { "status.yaml": "status", "gantry-cycles.yaml": "desk", "shift-schedule.yaml": "schedule" };
  let n = 0;
  const reply = ({ url, method, headers, body }) => {
    const path = url.replace("https://api.github.com/repos/molund/omc5", "");
    calls.push(`${method} ${path}`);
    assert.equal(headers.Authorization, "Bearer github_pat_x");
    if (status !== 200) return [status, "{}"];
    const b = body && JSON.parse(body);
    const json = (o) => [200, JSON.stringify(o)];
    const ref = path.match(/^\/git\/ref\/heads\/(\w+)$/)?.[1];
    if (ref) return refs[ref] ? json({ object: { sha: refs[ref] } }) : [404, "{}"];
    if (path.startsWith("/actions/runs")) return json({ workflow_runs: runs });
    if (method === "GET" && path.startsWith("/git/commits/"))
      return json({ tree: { sha: path.split("/").pop() }, committer: { date: new Date().toISOString() } });
    const file = path.match(/^\/contents\/(.+)\?ref=(.+)$/);
    if (file) return [200, trees.get(refs[file[2]] ?? file[2])[names[file[1]]]];
    if (path === "/git/trees") {
      const tree = { ...trees.get(b.base_tree) };
      for (const e of b.tree) tree[names[e.path]] = e.content;
      trees.set(`t${++n}`, tree);
      return json({ sha: `t${n}` });
    }
    if (path === "/git/commits") {
      trees.set(`c${++n}`, trees.get(b.tree));
      parents[`c${n}`] = b.parents[0];
      return json({ sha: `c${n}` });
    }
    if (method === "PATCH" && !refs.desk) return [422, "{}"];
    refs.desk = b.sha;
    return json({});
  };
  const send = (request, answer) =>
    setImmediate(() =>
      down ? answer(0, "The Internet connection appears to be offline.") : answer(...reply(JSON.parse(request))),
    );
  return { trees, refs, parents, calls, send };
}

/** Pushes it, and gives the widget's props after. */
const push = async (props, gh, token = "github_pat_x") => ({ ...props, ...(await call("run", props, token, gh.send)) });

/** iOS loads the widget again, with main at these files. */
async function refresh(props, main, { commit = "a".repeat(40), down = false, counts = [120, 7, 3] } = {}) {
  const asked = [];
  const names = { "status.yaml": "status", "gantry-cycles.yaml": "desk", "shift-schedule.yaml": "schedule" };
  const send = (request, answer) =>
    setImmediate(() => {
      const { url, headers, body } = JSON.parse(request);
      asked.push(url);
      assert.ok(!headers.Authorization, "no token");
      if (down) return answer(0, "offline");
      if (url.includes("/info/refs")) return answer(200, `003d${commit} refs/heads/main\n`);
      // the latest post's counts, from the site's own servers
      if (url === "https://comments.olund.ca/hearts/counts")
        return counts ? answer(200, JSON.stringify({ views: [counts[0]], hearts: [counts[1]] })) : answer(500, "");
      if (url === "https://comments.olund.ca/api/v1/counts?site=trackside")
        return counts ? answer(200, JSON.stringify([{ url: JSON.parse(body)[0], count: counts[2] }])) : answer(500, "");
      assert.ok(url.startsWith(`https://raw.githubusercontent.com/molund/omc5/${commit}/`), url);
      answer(200, main[names[url.split("/").pop()]]);
    });
  const change = await call("refresh", props, "", send);
  return { ...props, ...change, change, asked };
}

test("the check-in goes to the desk branch as a commit on top of main, and the widget moves on to it", async () => {
  const gh = gitHub();
  const before = picked();
  const after = await push(before, gh);
  assert.equal(after.failed, "");
  assert.equal(gh.parents[gh.refs.desk], "main1");
  assert.equal(gh.refs.main, "main1", "main is left to the site's workflow");
  const [{ span, stage }] = before.taps;
  assert.match(gh.trees.get(gh.refs.desk).desk, new RegExp(stage));
  assert.deepEqual([after.steps[0].span, after.steps[0].stage], [span, stage]);
  assert.deepEqual([after.taps, after.note, after.pushing, after.push], [[], "Pushed", 0, "yes"]);
  // iOS can't keep nulls with the widget
  assert.doesNotMatch(JSON.stringify({ ...after, log: "" }), /null/);
});

test("the app follows it: its own copy of the check-in goes, and it's under way until it lands", async () => {
  const after = await push(picked(), gitHub());
  const [{ tapped, head: sha, at }] = JSON.parse(after.pushed);
  const went = pushedFromWidget(files, [{ id: "mine", kind: "move", widget: tapped }], after.pushed, 0);
  assert.deepEqual([went.drop, went.add.length, went.head, went.at], [["mine"], 1, sha, at]);
  // as desk.js keeps it: shown on the widget as where the gantry is, with nothing picked
  const change = { ...went.add[0].change, id: "sent" };
  const shown = widgetPropsFor(files, [change], ["sent"], true);
  assert.deepEqual([shown.steps[0], shown.taps, shown.push], [after.steps[0], [], "yes"]);
  assert.equal(pushedFromWidget(files, [], after.pushed, at), null, "taken once");
});

test("one the app's copy already has isn't added again", async () => {
  const gh = gitHub();
  const after = await push(picked(), gh);
  assert.deepEqual(pushedFromWidget(gh.trees.get(gh.refs.desk), [], after.pushed, 0).add, []);
});

test("a second one goes on top of the first while that's still landing, and the app gets both", async () => {
  const gh = gitHub();
  const first = await push(picked(), gh);
  const landing = gh.refs.desk;
  const next = picked(1, gh.trees.get(landing));
  const second = await push({ ...next, pushed: first.pushed }, gh);
  assert.equal(second.note, "Pushed");
  assert.equal(gh.parents[gh.refs.desk], landing);
  assert.equal(pushedFromWidget(files, [], second.pushed, 0).add.length, 2);
});

test("a landing that failed is left behind", async () => {
  const runs = [
    { path: ".github/workflows/desk.yml", head_branch: "desk", status: "completed", conclusion: "failure" },
  ];
  const gh = gitHub({ desk: "bad", runs });
  await push(picked(), gh);
  assert.equal(gh.parents[gh.refs.desk], "main1");
});

test("the same check-in is never pushed twice", async () => {
  const gh = gitHub();
  await push(picked(), gh);
  const once = gh.refs.desk;
  const again = await push(picked(), gh);
  assert.equal(gh.refs.desk, once);
  assert.deepEqual([again.note, again.taps], ["Already logged", []]);
});

test("when it doesn't go, the check-in stays to try again, and the widget says why", async () => {
  const said = async (gh, token) => {
    const { taps, failed, pushing } = await push(picked(), gh, token);
    assert.deepEqual([taps.length, pushing], [1, 0]);
    return failed;
  };
  assert.equal(await said(gitHub({ down: true })), "No signal, try again");
  assert.equal(await said(gitHub({ status: 401 })), "Token expired, see app");
  assert.equal(await said(gitHub({ status: 403 })), "Token can't push, see app");
  assert.equal(await said(gitHub({ status: 500 })), "Didn't push, try again");
  assert.equal(await said(gitHub(), ""), "No token, see app");
});

test("it may push only when Settings says so, and not past a move that's waiting in the app", () => {
  assert.equal(widgetPropsFor(files, [], []).push, "");
  assert.equal(widgetPropsFor(files, [], [], true).push, "yes");
  const { span } = head;
  const move = {
    id: "m",
    kind: "move",
    time: head.updated.replace(/T.*/, "T23:45-07:00"),
    span: span + 1,
    complete: false,
  };
  const waiting = { ...move, stage: "arrived at span", message: "Move" };
  assert.equal(widgetPropsFor(files, [waiting], [], true).push, "app");
  assert.equal(widgetPropsFor(files, [waiting], ["m"], true).push, "yes", "it's in a push under way");
});

test("the push goes into the widget's button code once, however often it's added", () => {
  const source = readFileSync(here("../node_modules/expo-widgets/ios/Widgets/AppIntent.swift"), "utf8");
  const added = withPush(source, code);
  assert.equal(withPush(added, code), added);
  // over an older version of it
  assert.equal(
    withPush(added.replace("await LeashLogPush", "try? await LeashLogPush"), "old"),
    withPush(source, "old"),
  );
  assert.equal(added.split("await LeashLogPush.run(").length, 2);
  assert.throws(() => withPush("import AppIntents", code), /isn't the one/);
});

// main after check-ins at these steps on from the gantry's, and the time of the last one
const HOUR = 60 * 60 * 1000;
const start = parseKey(head.updated).getTime();
const mainAfter = (...hours) =>
  hours.reduce((from, h) => {
    const { span, stage } = widgetPropsFor(from, [], []).steps[1];
    const [{ change }] = checkInsFrom(from, [], [{ span, stage, tapped: start + h * HOUR }]);
    return { ...from, ...applyBoth(from, change) };
  }, files);

test("loading it again catches up with a check-in made somewhere else", async () => {
  const props = { ...widgetPropsFor(files, [], [], true), row: 2, note: "Pushed" };
  const after = await refresh(props, mainAfter(1));
  assert.deepEqual(after.steps[0], props.steps[1]);
  assert.notEqual(after.since, props.since);
  assert.notEqual(after.log, props.log, "the velocity's too");
  assert.deepEqual([after.row, after.note, after.push], [-1, "", "yes"]);
  assert.doesNotMatch(JSON.stringify({ ...after.change, log: "" }), /null/);
  // main hasn't moved since: one small request for it, two for the counts, and nothing to change
  const again = await refresh(after, mainAfter(1));
  assert.deepEqual([again.change, again.asked.length], [{}, 3]);
});

test("the latest post's counts come with each refresh, and stay when they can't be fetched or a check-in is pushed", async () => {
  const props = widgetPropsFor(files, [], [], true);
  assert.equal(props.glance.stats, undefined);
  const first = await refresh(props, files);
  const stats = { slug: props.glance.post, views: 120, hearts: 7, comments: 3 };
  assert.deepEqual(first.glance.stats, stats);
  // they've moved, and main hasn't
  const more = await refresh(first, files, { counts: [121, 8, 3] });
  assert.deepEqual([Object.keys(more.change), more.glance.stats.views], [["glance"], 121]);
  assert.deepEqual((await refresh(more, files, { counts: null })).change, {});
  // main has moved, and they can't be fetched
  assert.deepEqual((await refresh(first, mainAfter(1), { counts: null })).glance.stats, stats);
  const { span, stage } = props.steps[1];
  const tapped = start + 2 * HOUR;
  const pushed = await push({ ...first, taps: [{ step: 1, span, stage, tapped }], pushing: 1 }, gitHub());
  assert.deepEqual([pushed.note, pushed.glance.stats], ["Pushed", stats]);
});

test("with no signal, before the app has been opened, or while it pushes, nothing changes", async () => {
  const props = widgetPropsFor(files, [], []);
  assert.deepEqual((await refresh(props, files, { down: true })).change, {});
  assert.deepEqual((await refresh({ steps: [], taps: [] }, files)).change, {});
  assert.deepEqual((await refresh({ ...props, pushing: Date.now() }, mainAfter(1))).change, {});
});

test("a step that's picked stays picked, unless main has gone past it", async () => {
  const props = { ...picked(3), pushing: 0 };
  const [pick] = props.taps;
  const kept = await refresh(props, mainAfter(1));
  assert.deepEqual(kept.taps, [{ ...pick, step: 2 }]);
  assert.equal(kept.steps[2].stage, pick.stage);
  const passed = await refresh(props, mainAfter(3, 4, 5, 6));
  assert.deepEqual(passed.taps, []);
});

test("one the app has taken is still its own after a refresh, and one main went past isn't taken as undone", async () => {
  const { span, stage } = widgetPropsFor(files, [], []).steps[1];
  const tapped = start + 2 * HOUR;
  const [{ change, message }] = checkInsFrom(files, [], [{ span, stage, tapped }]);
  const changes = [{ ...change, id: "mine", message, widget: tapped }];
  const props = widgetPropsFor(files, changes, [], true);
  // the schedule moved main on, not the gantry
  const same = await refresh(props, files);
  assert.deepEqual([same.held, same.taps, same.waiting], [tapped, props.taps, 0]);
  assert.equal(takeFromWidget(files, changes, [], same, tapped), null);
  const past = await refresh(props, mainAfter(3, 4));
  assert.deepEqual([past.taps, past.held], [[], 0]);
  assert.equal(takeFromWidget(files, changes, [], past, tapped), null);
});

test("what's waiting in the app stays on top of main", async () => {
  const { span, stage } = widgetPropsFor(files, [], []).steps[1];
  const [{ change, message }] = checkInsFrom(files, [], [{ span, stage, tapped: start + 5 * HOUR }]);
  const props = widgetPropsFor(files, [{ ...change, id: "w", message }], [], true);
  const after = await refresh(props, files);
  assert.deepEqual([after.steps[0].stage, after.push, after.waiting], [stage, "app", 1]);
  // in a push from the app that has landed since: main has it now, and it isn't waiting
  const sent = widgetPropsFor(files, [{ ...change, id: "w", message }], ["w"], true);
  const landed = await refresh(sent, { ...files, ...applyBoth(files, change) });
  assert.deepEqual([landed.steps[0].stage, landed.push, landed.waiting], [stage, "yes", 0]);
});

test("its own push stays while it's landing, and one that never lands says so", async () => {
  const gh = gitHub();
  const pushed = await push(picked(), gh);
  const landing = await refresh(pushed, files);
  assert.deepEqual([landing.steps[0], landing.note, landing.push], [pushed.steps[0], "Pushed", "yes"]);
  const landed = await refresh(landing, gh.trees.get(gh.refs.desk));
  assert.deepEqual([landed.steps[0], landed.failed], [pushed.steps[0], ""]);

  const old = JSON.stringify(JSON.parse(pushed.pushed).map((p) => ({ ...p, at: p.at - 20 * 60 * 1000 })));
  const lost = await refresh({ ...pushed, pushed: old }, files);
  assert.equal(lost.failed, "Push didn't land, see app");
  assert.equal(lost.steps[0].stage, picked().steps[0].stage);
  assert.equal((await refresh(lost, gh.trees.get(gh.refs.desk))).failed, "", "it did after all");
});

test("the refresh goes into the widget's loading once", () => {
  const source = readFileSync(here("../node_modules/expo-widgets/ios/Widgets/TimelineProvider.swift"), "utf8");
  const added = withRefresh(source);
  assert.equal(withRefresh(added), added);
  assert.equal(added.split("LeashLogRefresh.shared.run(").length, 2);
  assert.throws(() => withRefresh("import WidgetKit"), /isn't the one/);
});

const landing = (status, conclusion = null) => ({
  path: ".github/workflows/desk.yml",
  head_branch: "desk",
  status,
  conclusion,
});
const deploying = (status, conclusion = null) => ({
  path: ".github/workflows/deploy.yml",
  event: "repository_dispatch",
  status,
  conclusion,
});

test("a push is followed until it's live", async () => {
  const runs = [];
  const gh = gitHub({ runs });
  let props = await push(picked(), gh);
  assert.equal(props.tracking, gh.refs.desk);
  assert.equal(props.note, "Pushed");
  const look = async () => {
    const change = await call("track", props, "github_pat_x", gh.send);
    props = { ...props, ...change };
    return change;
  };
  assert.deepEqual(await look(), {}, "no run yet");
  runs[0] = landing("in_progress");
  assert.deepEqual(await look(), { note: "Checking" });
  assert.deepEqual(await look(), {}, "still at it");
  runs[0] = landing("completed", "success");
  assert.deepEqual(await look(), { note: "Deploying" });
  runs.unshift(deploying("in_progress"));
  assert.deepEqual(await look(), {});
  runs[0] = deploying("completed", "success");
  assert.deepEqual(await look(), { tracking: "", note: "Live" });
  const asked = gh.calls.length;
  assert.deepEqual(await look(), {}, "done");
  assert.equal(gh.calls.length, asked, "and GitHub isn't asked any more");
});

test("a push that fails on the way says so, and isn't followed any more", async () => {
  const at = { tracking: "c1", trackedSince: Date.now(), note: "Checking" };
  const failed = (runs) => call("track", at, "github_pat_x", gitHub({ runs }).send);
  assert.deepEqual(await failed([landing("completed", "failure")]), {
    tracking: "",
    note: "",
    failed: "Push didn't land, see app",
  });
  assert.deepEqual(await failed([deploying("completed", "failure"), landing("completed", "success")]), {
    tracking: "",
    note: "",
    failed: "Deploy failed, see app",
  });
});

test("following a push waits out no signal, and gives up in the end", async () => {
  const at = { tracking: "c1", trackedSince: Date.now(), note: "Checking" };
  assert.deepEqual(await call("track", at, "github_pat_x", gitHub({ down: true }).send), {});
  const old = { ...at, trackedSince: Date.now() - 31 * 60 * 1000 };
  assert.deepEqual(await call("track", old, "github_pat_x", gitHub().send), { tracking: "", note: "" });
});

test("the widget follows the app's own push too", () => {
  const requestedAt = new Date().toISOString();
  const app = { via: "github", head: "c9", requestedAt };
  assert.deepEqual(trackingOf(app), { tracking: "c9", trackedSince: Date.parse(requestedAt), note: "Pushed" });
  assert.equal(trackingOf({ ...app, landed: true }).note, "Deploying");
  for (const none of [
    null,
    { ...app, failed: true },
    { kind: "push", requestId: "r" },
    { ...app, requestedAt: "2026-01-01T00:00:00Z" },
  ])
    assert.deepEqual(trackingOf(none), {});
});

test("a deleted widget's file goes from the Xcode project, and nothing else", () => {
  const lines = [
    "1 /* CheckIn.swift in Sources */,",
    "2 /* Velocity.swift in Sources */,",
    "3 /* Velocity.swift */,",
    "}",
  ];
  assert.equal(withoutWidgets(lines.join("\n"), ["Velocity"]), [lines[0], lines[3]].join("\n"));
});

test("a new widget is listed in the Xcode project beside index.swift, once, and can be taken out again", () => {
  const project = [
    "\t\tA935F11DC12B4B04B93178EA /* index.swift in Sources */ = {fileRef = CEB71D8ADC114A67A439BC49 /* index.swift */; };",
    "\t\tCEB71D8ADC114A67A439BC49 /* index.swift */ = {isa = PBXFileReference; path = index.swift; };",
    "\t\t\t\tCEB71D8ADC114A67A439BC49 /* index.swift */,",
    "\t\t\t\tA935F11DC12B4B04B93178EA /* index.swift in Sources */,",
    "\t\t\t\t8A057F9F24FD490AB471237F /* CheckIn.swift */,",
  ].join("\n");
  const next = withWidgets(project, ["CheckIn", "SpanProgress"]);
  const added = next.split("\n").filter((line) => line.includes("SpanProgress.swift"));
  assert.equal(added.length, 4);
  const [build, file] = added.map((line) => line.match(/[0-9A-F]{24}/)[0]);
  assert.notEqual(build, file);
  assert.ok(added[0].includes(`fileRef = ${file} `) && added[2].includes(file) && added[3].includes(build));
  assert.ok(!next.includes("index.swift */ = {isa = PBXFileReference; path = SpanProgress"));
  assert.equal(withWidgets(next, ["CheckIn", "SpanProgress"]), next);
  assert.equal(withoutWidgets(next, ["SpanProgress"]), project);
  assert.equal(withWidgets("no widgets yet", ["CheckIn"]), "no widgets yet");
});
