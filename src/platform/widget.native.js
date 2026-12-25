// The check-in widget, on the iPhone: what it shows, and the taps it has kept since the app was last open.
import checkIn from "../widget/CheckIn.js";

export const HAS_WIDGET = true;

/** @returns {Promise<Array<{ step: number, span: number, stage: string, tapped: number }>>} Oldest first. */
export async function readTaps() {
  try {
    const [entry] = await checkIn.getTimeline();
    return entry?.props?.taps ?? [];
  } catch {
    return [];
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
