// The check-in widget, on the iPhone: what it shows, and what was tapped on it since the app was last open. Its companion,
// Span progress, shows its `glance` (lib/glance.js).
import checkIn from "../widget/CheckIn.js";
import spanProgress from "../widget/SpanProgress.js";

export const HAS_WIDGET = true;

/**
 * @returns {Promise<{ taps: Array<{ step: number, span: number, stage: string, tapped: number }>, held: number, paged: boolean,
 *   pushed: string, pushing: number, stats?: object }>} The check-in on it, if any, the one the app gave it (its `tapped`, or 0), whether it's been
 *   paged since, what it has pushed since, when a push of its own that's under way began, and the latest post's counts
 *   (lib/postStats.js), if it has any.
 */
export async function readTaps() {
  try {
    const [entry] = await checkIn.getTimeline();
    const { taps = [], held = 0, row, pushed = "", pushing = 0, glance } = entry?.props ?? {};
    return { taps, held, paged: row >= 0, pushed, pushing, stats: glance?.stats };
  } catch {
    return { taps: [], held: 0, paged: false, pushed: "", pushing: 0 };
  }
}

/** What it shows, still turned the way the last tap on it left it. */
async function showGlance(glance) {
  const [entry] = await spanProgress.getTimeline().catch(() => []);
  spanProgress.updateSnapshot({ ...glance, fromArrival: !!entry?.props?.fromArrival });
}

/** Shows this on the widget and its companion. It replaces everything in it, the taps too, so they're taken first. */
export function showOnWidget(props) {
  try {
    checkIn.updateSnapshot(props);
    showGlance(props.glance);
  } catch {
    // the widget isn't worth stopping the app for
  }
}
