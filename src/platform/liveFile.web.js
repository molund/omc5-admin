// The artifact can't reach the comment server, the hearts service or Open-Meteo, so the push session saves their figures
// into it as live.json (tools/fetch-live.mjs), and they're read from there.
import { ownFile } from "./claude";

/**
 * The figures saved with the artifact.
 * @returns {Promise<{ fetchedAt: string, comments: Record<string, number>, hearts: Record<string, number>,
 *   views: Record<string, number>, weather: Record<string, string | null> } | null>}
 * @throws When there's no live.json yet.
 */
export async function savedLive() {
  try {
    return JSON.parse(await ownFile("live.json"));
  } catch {
    throw new Error("There are none saved yet: they come with the next push or refresh.");
  }
}
