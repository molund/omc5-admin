// The push session's copy of what the artifact can't fetch itself: every note's comment count, hearts and views, and the
// last 31 days' rain or snow, with the same code the phone app fetches them with (src/lib/liveData.js). The session saves
// the result into the Leash Log as live.json (docs/push-session.md), where the artifact reads it (src/platform/liveFile.web.js).
//
//   node fetch-live.mjs status.yaml live.json
//
// A source that can't be reached keeps what live.json already had from it, if it's there (the session saves the
// artifact's copy there first), with its reason under "errors"; the others are still written. Run with
// NODE_USE_ENV_PROXY=1 in a cloud session, so Node's fetch goes through its proxy.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fetchCommentCounts, fetchHearts, fetchWeather } from "../src/lib/liveData.js";
import { parseStatus } from "../src/lib/statusFile.js";
import { slugsOf } from "../src/lib/titles.js";

const [file, out] = process.argv.slice(2);
if (!file || !out) {
  console.error("usage: node fetch-live.mjs status.yaml live.json");
  process.exit(1);
}
const slugs = [...slugsOf(parseStatus(readFileSync(file, "utf8")).notes).values()];

const before = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
const live = { fetchedAt: new Date().toISOString() };
const errors = {};
// each source's fields in the file, kept from before when it fails
const FIELDS = { comments: ["comments"], hearts: ["hearts", "views"], weather: ["weather"] };
const get = async (name, f) => {
  try {
    await f();
  } catch (e) {
    errors[name] = e.message;
    for (const k of FIELDS[name]) if (before[k]) live[k] = before[k];
  }
};
await Promise.all([
  get("comments", async () => {
    const counts = await fetchCommentCounts(slugs);
    live.comments = Object.fromEntries(slugs.map((s) => [s, counts.get(s) ?? 0]));
  }),
  get("hearts", async () => Object.assign(live, await fetchHearts(slugs))),
  get("weather", async () => (live.weather = await fetchWeather(31))),
]);
if (Object.keys(errors).length) live.errors = errors;
writeFileSync(out, JSON.stringify(live) + "\n");
console.log(
  `${out}: ${slugs.length} notes${Object.entries(errors)
    .map(([k, v]) => `; no ${k}: ${v}`)
    .join("")}`,
);
