// The site's comment server, Remark42 at comments.olund.ca: how many comments each update and blog post has, for the
// Trackside page. One request for all of them; the thread addresses are the site's (threadUrl() in molund/omc5's
// src/lib/comments.js): the update's own Trackside page. The counts are kept on the phone and fetched again only when
// they're over an hour old or a note is missing from them. The artifact reads the push session's copy (liveFile.web.js).
import { load, save } from "../platform/storage";
import { savedLive } from "../platform/liveFile";
import { fetchCommentCounts, threadUrl } from "../lib/liveData.js";

const SITE = "https://clayton-clipper.olund.ca/";
const KEY = "comment-counts";
const STALE_MS = 60 * 60 * 1000;

export { threadUrl };

/** Where the site keeps update photos: a photo file's address there. */
export const photoUrl = (file) => `${SITE}images/sorry-im-a-shitty-photographer/${file}`;

/**
 * The comment counts of several notes, by slug: the kept ones while they're under an hour old and have every note.
 * With `fresh`, always from the server (before comments are turned off), and kept with the others without making them
 * look newer. In the artifact, the ones the push session saved, as old as the last push.
 * @param {string[]} slugs
 * @param {{ fresh?: boolean }} [opts]
 * @returns {Promise<Map<string, number>>} A slug missing from it has no thread yet: no comments.
 * @throws When the server can't be reached or answers with an error, or the artifact has none saved.
 */
export async function commentCounts(slugs, { fresh = false } = {}) {
  const saved = await savedLive();
  if (saved && !saved.comments) throw new Error(saved.errors?.comments ?? "The push session couldn't get them.");
  if (saved) return new Map(slugs.map((s) => [s, saved.comments[s] ?? 0]));
  const cache = load(KEY, null);
  if (!fresh && cache && Date.now() - cache.fetchedAt < STALE_MS && slugs.every((s) => s in cache.counts))
    return new Map(Object.entries(cache.counts));
  const counts = await fetchCommentCounts(slugs);
  const got = Object.fromEntries(slugs.map((s) => [s, counts.get(s) ?? 0]));
  save(
    KEY,
    fresh && cache ? { ...cache, counts: { ...cache.counts, ...got } } : { fetchedAt: Date.now(), counts: got },
  );
  return counts;
}
