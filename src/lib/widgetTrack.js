// The check-in widget following a push until it's live on the site, with the app closed: the site's workflow runs for its commit
// (services/github.js), as words beside the check-in's time. The native code (scripts/widgetPush.swift) runs `tracked` every few
// seconds for as long as iOS lets it, whenever iOS loads the widget again, and when the words are tapped.
import { followWith, pushStatus } from "../services/github.js";

const WORDS = { waiting: "Pushed", landing: "Checking", deploying: "Deploying", live: "Live" };
const FAILED = { failed: "Push didn't land, see app", "deploy-failed": "Deploy failed, see app" };
// long after a push is live or has failed: it's given up on
const GIVE_UP = 30 * 60 * 1000;

/**
 * @param {object} props What the widget has: `tracking` is the push's last commit, "" when there's none to follow, and
 *   `trackedSince` when it was pushed.
 * @param {string} token "" follows it without one, which GitHub allows less often.
 * @returns {Promise<object>} What to change in its props: nothing while it's at the same stage, or GitHub can't be reached.
 */
export async function tracked(props, token) {
  const head = props.tracking;
  if (!head) return {};
  if (Date.now() - props.trackedSince > GIVE_UP) return { tracking: "", note: "" };
  if (token) followWith(token, head);
  let stage;
  try {
    ({ stage } = await pushStatus(head));
  } catch {
    return {};
  }
  if (FAILED[stage]) return { tracking: "", note: "", failed: FAILED[stage] };
  if (stage === "live") return { tracking: "", note: WORDS.live };
  return WORDS[stage] === props.note ? {} : { note: WORDS[stage] };
}

/**
 * The props that follow a push from the app, or the widget's own once the app has taken it over, so that the widget goes on
 * with it when the app is closed.
 * @param {object|null} push The desk's (state/desk.js).
 */
export function trackingOf(push) {
  if (push?.via !== "github" || !push.head || push.failed) return {};
  const since = Date.parse(push.requestedAt);
  if (!(Date.now() - since < GIVE_UP)) return {};
  return { tracking: push.head, trackedSince: since, note: push.landed ? WORDS.deploying : WORDS.waiting };
}
