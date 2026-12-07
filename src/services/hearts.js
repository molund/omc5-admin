// The hearts and views of each update and blog post, from the site's hearts service (molund/omc5's hearts/, at
// comments.olund.ca/hearts/), for the Trackside page. Kept on the phone so they show at once, and fetched again only when
// they're over an hour old or a note is missing from them. Anywhere the request can't be made, the kept ones stay. The
// artifact reads the push session's copy (liveFile.web.js).
import { load, save } from "../platform/storage";
import { savedLive } from "../platform/liveFile";
import { fetchHearts } from "../lib/liveData.js";

const KEY = "hearts";
const STALE_MS = 60 * 60 * 1000;

/** @returns {{ fetchedAt: number, hearts: Record<string, number>, views: Record<string, number> }} The kept counts, by slug. */
const kept = () => load(KEY, null) ?? { fetchedAt: 0, hearts: {}, views: {} };

/** @returns {{ hearts: Record<string, number>, views: Record<string, number> }} The kept counts, by slug. */
export const cachedHearts = () => {
  const { hearts, views } = kept();
  return { hearts, views };
};

/**
 * Fetches the counts when the kept ones are over an hour old or miss a note, and keeps them. With `fresh`, fetches the
 * given notes' counts whatever their age and keeps them over the kept ones (the others' and the time they came stay). In
 * the artifact, the ones the push session saved.
 * @param {string[]} slugs Every note's slug, or with `fresh`, the ones to fetch.
 * @param {{ fresh?: boolean }} [options]
 * @returns {Promise<{ hearts: Record<string, number>, views: Record<string, number> } | null>} The new counts (with
 *   `fresh`, all the kept ones), or null when nothing was fetched.
 */
export async function refreshHearts(slugs, { fresh = false } = {}) {
  const saved = await savedLive().catch(() => null);
  if (saved?.hearts) {
    const got = { hearts: saved.hearts ?? {}, views: saved.views ?? {} };
    save(KEY, { fetchedAt: Date.parse(saved.fetchedAt) || 0, ...got });
    return got;
  }
  const cache = kept();
  const recent = Date.now() - cache.fetchedAt < STALE_MS;
  if (!fresh && recent && slugs.every((s) => s in cache.hearts)) return null;
  try {
    const { hearts, views } = await fetchHearts(slugs);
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
