// The figures the Leash Log reads from outside servers: each post's comment count (the site's Remark42), its hearts and
// views (the site's hearts service) and each day's rain or snow in Cloverdale, BC (Open-Meteo, free, no key). The phone
// app fetches them itself (services/remark42.js, hearts.js, weather.js). The artifact can't reach those servers, so the
// push session fetches them with tools/fetch-live.mjs and saves them into it as live.json, which the artifact reads.

const COMMENTS = "https://comments.olund.ca";
const SITE_ID = "trackside";
const SITE = "https://clayton-clipper.olund.ca/";
const HEARTS = "https://comments.olund.ca/hearts/counts";
// the most slugs the hearts service takes in one call (maxSlugsPerPage in hearts/server.go)
const BATCH = 50;
const WEATHER =
  "https://api.open-meteo.com/v1/forecast?latitude=49.10&longitude=-122.72&daily=rain_sum,snowfall_sum" +
  "&timezone=America%2FVancouver&forecast_days=1&past_days=";
const RAIN_MM = 5;
const HEAVY_RAIN_MM = 15;
// Open-Meteo gives snowfall in cm: this is 1 mm
const SNOW_CM = 0.1;

/** A note's thread address, from its `?post=` slug. */
export const threadUrl = (slug) => `${SITE}trackside/${slug}/`;

/**
 * The comment counts of several notes, from the comment server.
 * @param {string[]} slugs
 * @returns {Promise<Map<string, number>>} A slug missing from it has no thread yet: no comments.
 * @throws When the server can't be reached or answers with an error.
 */
export async function fetchCommentCounts(slugs) {
  const res = await fetch(`${COMMENTS}/api/v1/counts?site=${SITE_ID}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(slugs.map(threadUrl)),
  });
  if (!res.ok) throw new Error(`The comment server answered ${res.status}.`);
  const bySlug = new Map(slugs.map((s) => [threadUrl(s), s]));
  return new Map((await res.json()).map((p) => [bySlug.get(p.url), p.count]));
}

/**
 * The hearts and views of several notes, from the hearts service.
 * @param {string[]} slugs
 * @returns {Promise<{ hearts: Record<string, number>, views: Record<string, number> }>}
 * @throws When the service can't be reached or answers with an error.
 */
export async function fetchHearts(slugs) {
  const hearts = {},
    views = {};
  for (let i = 0; i < slugs.length; i += BATCH) {
    const batch = slugs.slice(i, i + BATCH);
    // a text/plain body, as the site sends it (no CORS preflight)
    const res = await fetch(HEARTS, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ slugs: batch }),
    });
    if (!res.ok) throw new Error(`The hearts service answered ${res.status}.`);
    const r = await res.json();
    batch.forEach((s, j) => {
      hearts[s] = r.hearts?.[j] ?? 0;
      views[s] = r.views?.[j] ?? 0;
    });
  }
  return { hearts, views };
}

/** A day's weather icon, or null for a dry one: snow over rain when it had both. */
function kind(rainMm, snowCm) {
  if (snowCm >= SNOW_CM) return "snow";
  if (rainMm >= HEAVY_RAIN_MM) return "heavyRain";
  if (rainMm >= RAIN_MM) return "rain";
  return null;
}

/**
 * Each day's rain or snow, from Open-Meteo: today and the days before it.
 * @param {number} pastDays
 * @returns {Promise<Record<string, "rain" | "heavyRain" | "snow" | null>>} By BC date.
 * @throws When Open-Meteo can't be reached or answers with an error.
 */
export async function fetchWeather(pastDays) {
  const res = await fetch(WEATHER + pastDays);
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}.`);
  const { daily } = await res.json();
  return Object.fromEntries(
    daily.time.map((day, i) => [day, kind(daily.rain_sum[i] ?? 0, daily.snowfall_sum[i] ?? 0)]),
  );
}
