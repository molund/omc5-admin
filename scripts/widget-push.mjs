// Lets the check-in widget push by itself: expo-widgets' buttons can only change what the widget shows, so this adds the push to
// its native button code, in node_modules (ios/Widgets/AppIntent.swift): scripts/widgetPush.swift, and src/lib/widgetPush.js
// bundled into it. `npm run ios` and `npm run release` run it first. Running it again replaces what it added.
import { build } from "esbuild";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const library = `${root}node_modules/expo-widgets/`;

const START = "\n// --- Leash Log: the widget's push (scripts/widget-push.mjs) ---\n";
const CALL = `    // Leash Log {
    if let newProps, ((newProps["pushing"] as? NSNumber)?.doubleValue ?? 0) > 0 {
      // "Pushing…" first, then the push
      WidgetCenter.shared.reloadTimelines(ofKind: source)
      await LeashLogPush.run(source: source, entryIndex: entryIndex)
    }
    // } Leash Log

`;
const IMPORTS = "import Foundation\nimport JavaScriptCore\nimport Security\n";
// where a tap's new props have been kept, in the widget's own button
const AFTER_KEPT = "    WidgetsEvents.shared.sendNotification(type: .userEvent";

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Expo uses a compiled copy of a library that comes with one, and what's added here wouldn't be in it
  if (existsSync(`${library}prebuilds`))
    throw new Error(
      "expo-widgets comes compiled now: list it in expo.autolinking.ios.buildFromSource in package.json.",
    );
  const file = `${library}ios/Widgets/AppIntent.swift`;
  const now = readFileSync(file, "utf8");
  const next = withPush(now, await pushCode());
  if (next !== now) writeFileSync(file, next);
}
