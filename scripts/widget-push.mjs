// Lets the check-in widget push, and refresh from main, by itself: expo-widgets can only show what the app gave it and what a tap
// makes of that, so this adds both to its native code, in node_modules: scripts/widgetPush.swift, with src/lib/widgetPush.js
// bundled into it, to its buttons (ios/Widgets/AppIntent.swift), and the refresh to its loading (TimelineProvider.swift). `npm run ios` and `npm run release` run it first. Running it again replaces what it added.
// It also takes the widgets that have been deleted out of the Xcode project, and puts new ones in.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const library = `${root}node_modules/expo-widgets/`;

const START = "\n// --- Leash Log: the widget's push (scripts/widget-push.mjs) ---\n";
const CALL = `    // Leash Log {
    LeashLogRefresh.tapped()
    if let newProps, ((newProps["pushing"] as? NSNumber)?.doubleValue ?? 0) > 0 {
      // "Pushing…" first, then the push
      WidgetCenter.shared.reloadTimelines(ofKind: source)
      await LeashLogPush.run(source: source, entryIndex: entryIndex)
    }
    if target?.hasPrefix("check:") == true {
      await LeashLogPush.refresh(source: source, doing: "track")
    }
    await LeashLogTracker.shared.start()
    // } Leash Log

`;
const IMPORTS = "import Foundation\nimport JavaScriptCore\nimport Security\n";
// where a tap's new props have been kept, in the widget's own button
const AFTER_KEPT = "    WidgetsEvents.shared.sendNotification(type: .userEvent";

const LOAD = `    let entries = parseTimeline(identifier: groupIdentifier, name: name, family: context.family)

    let timeline = Timeline<WidgetsTimelineEntry>(entries: entries, policy: .atEnd)
    completion(timeline)
`;
const LOAD_REFRESHED = `    // Leash Log {
    // main first, and again in half an hour, or when iOS next allows it; every minute while a push is on its way to the site
    let name = self.name
    let family = context.family
    let isPreview = context.isPreview
    Task {
      if !isPreview {
        if LeashLogPush.isTracking && !LeashLogRefresh.justTapped {
          await LeashLogPush.refresh(source: name, doing: "track")
        }
        await LeashLogRefresh.shared.run(source: name)
      }
      let entries = LeashLogClock.entries(parseTimeline(identifier: groupIdentifier, name: name, family: family), name: name)
      let wait: TimeInterval = LeashLogPush.isTracking ? 60 : 30 * 60
      completion(Timeline(entries: entries, policy: .after(Date().addingTimeInterval(wait))))
      if !isPreview {
        await LeashLogTracker.shared.start()
      }
    }
    // } Leash Log
`;
// what an earlier version of this script put there, before it had the marks around it
const LOAD_BEFORE = / *\/\/ Leash Log: main first[^]*?30 \* 60\)\)\)\)\n    \}\n/;

/** expo-widgets' TimelineProvider.swift, with the refresh in it. */
export function withRefresh(source) {
  const own = source
    .replace(/ *\/\/ Leash Log \{\n[^]*?\/\/ \} Leash Log\n/, () => LOAD)
    .replace(LOAD_BEFORE, () => LOAD);
  if (!own.includes(LOAD))
    throw new Error(
      "expo-widgets' TimelineProvider.swift isn't the one scripts/widget-push.mjs knows, so the widget can't refresh.",
    );
  return own.replace(LOAD, () => LOAD_REFRESHED);
}

/** The push as a script for JavaScriptCore, which has nothing of a browser's or Node's. */
export async function pushCode() {
  const { outputFiles } = await build({
    entryPoints: [`${root}src/lib/widgetPush.js`],
    bundle: true,
    minify: true,
    format: "iife",
    globalName: "leashLogPush",
    target: "es2020",
    charset: "ascii",
    legalComments: "none",
    write: false,
  });
  return outputFiles[0].text.trim();
}

/** expo-widgets' AppIntent.swift, with the push in it. */
export function withPush(source, code) {
  const own = source
    .split(START)[0]
    .replace(IMPORTS, "")
    .replace(/ *\/\/ Leash Log \{\n[^]*?\/\/ \} Leash Log\n\n/, "");
  const [before, rest] = own.split("struct WidgetUserInteraction: AppIntent {");
  if (!rest?.includes(AFTER_KEPT) || !rest.includes("let newProps: [String: Any]?"))
    throw new Error(
      "expo-widgets' AppIntent.swift isn't the one scripts/widget-push.mjs knows, so the widget can't push.",
    );
  return [
    IMPORTS,
    before,
    "struct WidgetUserInteraction: AppIntent {",
    rest.replace(AFTER_KEPT, `${CALL}${AFTER_KEPT}`),
    START,
    readFileSync(`${root}scripts/widgetPush.swift`, "utf8"),
    `\nprivate let leashLogPushCode = "${Buffer.from(code).toString("base64")}"\n`,
  ].join("");
}

/**
 * The Xcode project without the files of the widgets that have gone from app.json: Expo deletes those files, but leaves them in a
 * project that's already there, which then can't be built.
 * @param {string} project project.pbxproj.
 * @param {string[]} gone Their names.
 */
export const withoutWidgets = (project, gone) =>
  project
    .split("\n")
    .filter((line) => !gone.some((name) => line.includes(`/* ${name}.swift`)))
    .join("\n");

/**
 * The Xcode project with the files of the widgets that are new in app.json: Expo writes those files, but lists them only in a
 * project it's making, so one that's already there can't be built. Each is listed wherever the widgets' index.swift is.
 * @param {string} project project.pbxproj.
 * @param {string[]} names Every widget's name.
 */
export function withWidgets(project, names) {
  const listed = (name) => project.includes(`/* ${name}.swift`);
  // no widgets in the project yet: Expo lists them all when it adds them
  if (!listed("index")) return project;
  const added = names.filter((name) => !listed(name));
  return project
    .split("\n")
    .flatMap((line) => {
      if (!line.includes("/* index.swift")) return [line];
      const own = (name) =>
        line
          .replaceAll("index.swift", `${name}.swift`)
          .replace(/\b[0-9A-F]{24}\b/g, (id) =>
            createHash("sha256").update(`${id} ${name}`).digest("hex").slice(0, 24).toUpperCase(),
          );
      return [line, ...added.map(own)];
    })
    .join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Expo uses a compiled copy of a library that comes with one, and what's added here wouldn't be in it
  if (existsSync(`${library}prebuilds`))
    throw new Error(
      "expo-widgets comes compiled now: list it in expo.autolinking.ios.buildFromSource in package.json.",
    );
  const code = await pushCode();
  for (const [name, change] of [
    ["AppIntent", (source) => withPush(source, code)],
    ["TimelineProvider", withRefresh],
  ]) {
    const file = `${library}ios/Widgets/${name}.swift`;
    const now = readFileSync(file, "utf8");
    const next = change(now);
    if (next !== now) writeFileSync(file, next);
  }

  // the widgets the Xcode project was last made with
  const target = `${root}ios/ExpoWidgetsTarget/`;
  const made = `${target}ExpoWidgetsLayoutRegistry.config.json`;
  // it keeps the name the app had when it was made
  const xcodeproj = existsSync(`${root}ios`) && readdirSync(`${root}ios`).find((f) => f.endsWith(".xcodeproj"));
  const project = `${root}ios/${xcodeproj}/project.pbxproj`;
  if (existsSync(made) && existsSync(project)) {
    const { expo } = JSON.parse(readFileSync(`${root}app.json`, "utf8"));
    const { widgets } = expo.plugins.find((p) => p[0] === "expo-widgets")[1];
    const gone = JSON.parse(readFileSync(made, "utf8"))
      .widgets.map((w) => w.name)
      .filter((name) => !widgets.some((w) => w.name === name));
    const now = readFileSync(project, "utf8");
    const next = withWidgets(
      withoutWidgets(now, gone),
      widgets.map((w) => w.name),
    );
    if (next !== now) writeFileSync(project, next);
  }
}
