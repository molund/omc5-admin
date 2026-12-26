// The check-in widget, on the iPhone: what it shows, and what was tapped on it since the app was last open.
import checkIn from "../widget/CheckIn.js";

export const HAS_WIDGET = true;

/**
 * @returns {Promise<{ taps: Array<{ step: number, span: number, stage: string, tapped: number }>, held: number }>} The check-in
 *   on it, if any, and the one the app gave it (its `tapped`, or 0).
 */
export async function readTaps() {
  try {
    const [entry] = await checkIn.getTimeline();
    return { taps: entry?.props?.taps ?? [], held: entry?.props?.held ?? 0 };
  } catch {
    return { taps: [], held: 0 };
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
