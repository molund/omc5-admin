// The check-in widget's own push (src/lib/widgetPush.js), as the text that goes into its native code, run as iOS runs it: in a
// context with nothing of a browser's or Node's, its requests answered by a fake GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { pushedFromWidget, widgetPropsFor } from "../src/lib/checkInWidget.js";
import { headerOf, parseStatus } from "../src/lib/statusFile.js";
import { parseKey } from "../src/lib/time.js";
import { pushCode, withPush } from "../scripts/widget-push.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const files = {
  status: readFileSync(here("fixtures/status.yaml"), "utf8"),
  desk: readFileSync(here("fixtures/gantry-cycles.yaml"), "utf8"),
  schedule: "",
};
const head = headerOf(parseStatus(files.status));
const code = await pushCode();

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
async function push(props, gh, token = "github_pat_x") {
  const context = vm.createContext({});
  vm.runInContext(code, context);
  const answer = await new Promise(
    (done) =>
      Object.assign(context, { p: JSON.stringify(props), t: token, s: gh.send, d: done }) &&
      vm.runInContext("leashLogPush.run(p, t, s, d)", context),
  );
  return { ...props, ...JSON.parse(answer) };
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
