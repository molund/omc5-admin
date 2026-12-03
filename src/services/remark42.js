// The site's comment server, Remark42 at comments.olund.ca: how many comments each update and blog post has, for the
// Trackside page. One request for all of them; the thread addresses are the site's (threadUrl() in molund/omc5's
// src/lib/comments.js): the update's own Trackside page. The counts are kept on the phone and fetched again only when
// they're over an hour old or a note is missing from them.
import { load, save } from "../platform/storage";

const HOST = "https://comments.olund.ca";
const SITE_ID = "trackside";
const SITE = "https://clayton-clipper.olund.ca/";
const KEY = "comment-counts";
const STALE_MS = 60 * 60 * 1000;

/** A note's thread address, from its `?post=` slug. */
export const threadUrl = (slug) => `${SITE}trackside/${slug}/`;

/** Where the site keeps update photos: a photo file's address there. */
export const photoUrl = (file) => `${SITE}images/sorry-im-a-shitty-photographer/${file}`;

/**
 * The comment counts of several notes, by slug: the kept ones while they're under an hour old and have every note.
 * With `fresh`, always from the server (before comments are turned off), and kept with the others without making them
 * look newer.
 * @param {string[]} slugs
 * @param {{ fresh?: boolean }} [opts]
 * @returns {Promise<Map<string, number>>} A slug missing from it has no thread yet: no comments.
 * @throws When the server can't be reached or answers with an error.
 */
export async function commentCounts(slugs, { fresh = false } = {}) {
  const cache = load(KEY, null);
  if (!fresh && cache && Date.now() - cache.fetchedAt < STALE_MS && slugs.every((s) => s in cache.counts))
    return new Map(Object.entries(cache.counts));
  const res = await fetch(`${HOST}/api/v1/counts?site=${SITE_ID}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(slugs.map(threadUrl)),
  });
  if (!res.ok) throw new Error(`The comment server answered ${res.status}.`);
  const bySlug = new Map(slugs.map((s) => [threadUrl(s), s]));
  const counts = new Map((await res.json()).map((p) => [bySlug.get(p.url), p.count]));
  const got = Object.fromEntries(slugs.map((s) => [s, counts.get(s) ?? 0]));
  save(
    KEY,
    fresh && cache ? { ...cache, counts: { ...cache.counts, ...got } } : { fetchedAt: Date.now(), counts: got },
  );
  return counts;
}
