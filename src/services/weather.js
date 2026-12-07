// Each day's rain or snow in Cloverdale, BC, for the day bars in Velocity, from Open-Meteo (free, no key). Kept on the phone so
// the icons show at once and with no signal; fetched again only when it's over an hour old or today or yesterday is missing.
// Anywhere the request can't be made, it just stays empty. The artifact can't reach outside servers: it reads the push
// session's copy (liveFile.web.js).
import { load, save } from "../platform/storage";
import { savedLive } from "../platform/liveFile";
import { fetchWeather } from "../lib/liveData.js";
import { dayOf, todayKey } from "../lib/time.js";

const KEY = "weather";
const STALE_MS = 60 * 60 * 1000;
const KEEP_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** @returns {Record<string, "rain" | "heavyRain" | "snow" | null>} The stored days, by BC date. */
export const cachedWeather = () => load(KEY, null)?.days ?? {};

/**
 * Fetches the latest days when the cache needs it, and keeps them. In the artifact, the ones the push session saved.
 * @returns {Promise<Record<string, "rain" | "heavyRain" | "snow" | null> | null>} The new days, or null when nothing changed.
 */
export async function refreshWeather() {
  const saved = await savedLive().catch(() => null);
  if (saved?.weather) {
    save(KEY, { fetchedAt: Date.parse(saved.fetchedAt) || 0, days: saved.weather });
    return saved.weather;
  }
  const cache = load(KEY, null) ?? { fetchedAt: 0, days: {} };
  const yesterday = dayOf(new Date(Date.now() - DAY_MS));
  const fresh = Date.now() - cache.fetchedAt < STALE_MS;
  if (fresh && todayKey() in cache.days && yesterday in cache.days) return null;
  try {
    const days = { ...cache.days, ...(await fetchWeather(Object.keys(cache.days).length ? 2 : 31)) };
    const oldest = dayOf(new Date(Date.now() - KEEP_DAYS * DAY_MS));
    for (const day of Object.keys(days)) if (day < oldest) delete days[day];
    save(KEY, { fetchedAt: Date.now(), days });
    return days;
  } catch {
    return null;
  }
}
