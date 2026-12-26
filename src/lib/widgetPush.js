// The check-in widget's own push, with the app closed and the phone locked, as in the car. scripts/widget-push.mjs bundles this, with
// the app's own push (services/github.js), into the widget's native code (scripts/widgetPush.swift), which runs it when Push
// is tapped, with the token kept for it (platform/secrets) and a fetch that reaches only api.github.com.
import { applyBoth } from "./deskChanges.js";
import { checkInsFrom, widgetProps } from "./checkInWidget.js";
import { parseDesk } from "./deskFile.js";
import { withStats } from "./postStats.js";
import { parseStatus } from "./statusFile.js";
import { refreshed } from "./widgetRefresh.js";
import { tracked } from "./widgetTrack.js";
import { filesAt, pushChanges, stillLanding } from "../services/github.js";

const view = (files) => ({
  parsed: parseStatus(files.status),
  deskEntries: parseDesk(files.desk, files.schedule),
  desk: files.desk,
});

// what went wrong, short enough for the small widget
const WORDS = {
  offline: "No signal, try again",
  token_rejected: "Token expired, see app",
  no_write: "Token can't push, see app",
  format: "Update the app to push",
};

/**
 * Pushes the check-in that's picked on the widget, as its own commit, on top of main or of a push still landing.
 * @param {object} props What the widget has.
 * @param {string} token
 * @returns {Promise<object>} What to change in its props. The check-in stays when it didn't go, to try again.
 */
export async function pushCheckIn(props, token) {
  const pick = props.taps?.at(-1);
  if (!pick) return { pushing: 0 };
  if (!token) return { pushing: 0, failed: "No token, see app" };
  try {
    const onTop = await stillLanding(token);
    const files = await filesAt(token, onTop ?? "main");
    const [checkIn] = checkInsFrom(files, [], [pick]);
    const done = { pushing: 0, failed: "", push: props.push };
    // it's there already: pushed from somewhere else, or by an earlier try whose answer was lost
    if (!checkIn) return { ...shown(files, props), ...done, row: 0, note: "Already logged" };
    const { change, message } = checkIn;
    const { head } = await pushChanges({ token, changes: [{ ...change, id: "widget", message }], photos: {}, onTop });
    const after = { ...files, ...applyBoth(files, change) };
    return {
      ...shown(after, props),
      ...done,
      row: 0,
      note: "Pushed",
      // followed until it's live (lib/widgetTrack.js)
      tracking: head,
      trackedSince: Date.now(),
      // for the app, to follow it (lib/checkInWidget.js, pushedFromWidget); as text, since iOS can't keep the nulls in it
      pushed: JSON.stringify([
        ...JSON.parse(props.pushed || "[]"),
        { head, change, message, tapped: pick.tapped, at: Date.now() },
      ]),
    };
  } catch (e) {
    return { pushing: 0, failed: WORDS[e?.code] ?? "Didn't push, try again" };
  }
}

// what it shows with these files, keeping the post's counts until the next refresh
const shown = (files, props) => {
  const next = widgetProps(view(files), props.waiting ?? 0);
  return { ...next, glance: withStats(next.glance, props.glance?.stats) };
};

/** Has fetch go through the native code's `send`. */
function useFetch(send) {
  globalThis.fetch = (url, { method = "GET", headers = {}, body = "" } = {}) =>
    new Promise((resolve, reject) =>
      send(JSON.stringify({ url, method, headers, body }), (status, text) =>
        status
          ? resolve({
              status,
              ok: status >= 200 && status < 300,
              headers: { get: () => null },
              text: async () => text,
              json: async () => JSON.parse(text),
            })
          : reject(new Error(text)),
      ),
    );
}

/**
 * What the native code calls: `run` to push, `track` to follow that push, `refresh` to catch up with main. JavaScriptCore has no fetch, so it hands one over.
 * @param {string} props The widget's props, as JSON.
 * @param {string} token "" for refresh, which needs none.
 * @param {(request: string, answer: (status: number, text: string) => void) => void} send Sends a request (JSON: url, method,
 *   headers, body). Status 0 is no answer.
 * @param {(props: string) => void} done
 */
export function run(props, token, send, done) {
  useFetch(send);
  pushCheckIn(JSON.parse(props), token).then((change) => done(JSON.stringify(change)));
}

export function refresh(props, token, send, done) {
  useFetch(send);
  refreshed(JSON.parse(props)).then((change) => done(JSON.stringify(change)));
}

export function track(props, token, send, done) {
  useFetch(send);
  tracked(JSON.parse(props), token).then((change) => done(JSON.stringify(change)));
}
