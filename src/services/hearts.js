// The hearts and views of each update and blog post, from the site's hearts service (molund/omc5's hearts/, at
// comments.olund.ca/hearts/), for the Trackside page. Kept on the phone so they show at once, and fetched again only when
// they're over an hour old or a note is missing from them. Asks for the views (`"views": true`), which the service sends
// whether or not they're public yet. Anywhere the request can't be made, the kept ones stay.
import { load, save } from "../platform/storage";

const KEY = "hearts";
const URL = "https://comments.olund.ca/hearts/counts";
const STALE_MS = 60 * 60 * 1000;
// the most slugs the service takes in one call (maxSlugsPerPage in hearts/server.go)
const BATCH = 50;

/** @returns {{ fetchedAt: number, hearts: Record<string, number>, views: Record<string, number> }} The kept counts, by slug. */
const kept = () => load(KEY, null) ?? { fetchedAt: 0, hearts: {}, views: {} };

/** @returns {{ hearts: Record<string, number>, views: Record<string, number> }} The kept counts, by slug. */
export const cachedHearts = () => {
  const { hearts, views } = kept();
  return { hearts, views };
};

/**
 * Fetches the counts when the kept ones are over an hour old or miss a note, and keeps them. With `fresh`, fetches the
 * given notes' counts whatever their age and keeps them over the kept ones (the others' and the time they came stay).
 * @param {string[]} slugs Every note's slug, or with `fresh`, the ones to fetch.
 * @param {{ fresh?: boolean }} [options]
 * @returns {Promise<{ hearts: Record<string, number>, views: Record<string, number> } | null>} The new counts (with
 *   `fresh`, all the kept ones), or null when nothing was fetched.
 */
export async function refreshHearts(slugs, { fresh = false } = {}) {
  const cache = kept();
  const recent = Date.now() - cache.fetchedAt < STALE_MS;
  if (!fresh && recent && slugs.every((s) => s in cache.hearts)) return null;
  try {
    const hearts = {},
      views = {};
    for (let i = 0; i < slugs.length; i += BATCH) {
      const batch = slugs.slice(i, i + BATCH);
      // a text/plain body, as the site sends it (no CORS preflight)
      const res = await fetch(URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ slugs: batch, views: true }),
      });
      if (!res.ok) return null;
      const r = await res.json();
      batch.forEach((s, j) => {
        hearts[s] = r.hearts?.[j] ?? 0;
        views[s] = r.views?.[j] ?? 0;
      });
    }
    if (fresh) {
      const merged = { hearts: { ...cache.hearts, ...hearts }, views: { ...cache.views, ...views } };
      save(KEY, { fetchedAt: cache.fetchedAt, ...merged });
      return merged;
    }
    save(KEY, { fetchedAt: Date.now(), hearts, views });
    return { hearts, views };
  } catch {
    return null;
  }
}
