// The check-in widget, on the iPhone: what it shows, and what was tapped on it since the app was last open.
import checkIn from "../widget/CheckIn.js";

export const HAS_WIDGET = true;

/**
 * @returns {Promise<{ taps: Array<{ step: number, span: number, stage: string, tapped: number }>, held: number, paged: boolean }>} The
 *   check-in on it, if any, the one the app gave it (its `tapped`, or 0), and whether it's been paged since.
 */
export async function readTaps() {
  try {
    const [entry] = await checkIn.getTimeline();
    return { taps: entry?.props?.taps ?? [], held: entry?.props?.held ?? 0, paged: entry?.props?.row != null };
  } catch {
    return { taps: [], held: 0, paged: false };
  }
}

/** Shows this on the widget. It replaces everything in it, the taps too, so they're taken first. */
export function showOnWidget(props) {
  try {
    checkIn.updateSnapshot(props);
  } catch {
    // the widget isn't worth stopping the app for
  }
}
