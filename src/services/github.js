// Pushing from the phone, straight to GitHub with Mike's fine-grained token (Contents: read and write on molund/omc5 only).
// Each waiting change is applied, in order, to status.yaml as it is on main now (the same code as the Leash Log:
// lib/changes.js), and made into its own commit with its photos, by "Mike Olund (Leash Log)". The desk branch is then
// pointed at the last one. The site's "Land Leash Log changes" workflow (.github/workflows/desk.yml in molund/omc5)
// checks the commits only change status.yaml and add photos, builds the site, moves main up to them and starts the deploy.
// Plain JS: the token is passed in (platform/secrets reads it, after Face ID), and only ever sent to api.github.com.
import deskConfig from "../../desk.config.json";
import { Conflict, photosOf } from "../lib/changes.js";
import { applyBoth } from "../lib/deskChanges.js";
import { EMPTY_DESK } from "../lib/deskFile.js";
import { tooNew, tooNewMessage } from "../lib/format.js";

const [, OWNER, REPO] = deskConfig.repoUrl.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/);
export const REPO_NAME = `${OWNER}/${REPO}`;
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
export const BRANCH = "desk";
export const AUTHOR = { name: "Mike Olund (Leash Log)", email: "mike@oxd.com" };
const PHOTOS = "public/images/sorry-im-a-shitty-photographer";
const WORKFLOW = ".github/workflows/desk.yml";
const DEPLOY = ".github/workflows/deploy.yml";
export const NEW_TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

export class GitHubError extends Error {
  /**
   * @param {string} code
   * @param {string} message What to do, in plain words.
   * @param {string} [detail] GitHub's own words.
   */
  constructor(code, message, detail = "") {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

/**
 * When the token expires, from GitHub's github-authentication-token-expiration header ("2027-02-03 12:00:00 UTC" or
 * "2027-02-03 12:00:00 -0800"), as an ISO string; null when it never expires or there's no header.
 */
export function parseExpiry(header) {
  const m = header?.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (UTC|[+-]\d{4})$/);
  if (!m) return null;
  const zone = m[3] === "UTC" ? "Z" : `${m[3].slice(0, 3)}:${m[3].slice(3)}`;
  const date = new Date(`${m[1]}T${m[2]}${zone}`);
  return isNaN(date) ? null : date.toISOString();
}

/** One GitHub API call with the token: its JSON, or its text when `raw`. Remembers the token's expiry in `seen`. */
async function call(token, seen, method, path, body, raw = false) {
  let res;
  try {
    res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
  } catch (e) {
    throw new GitHubError("offline", "GitHub couldn't be reached. Check the connection and try again.", e.message);
  }
  const expiry = res.headers?.get?.("github-authentication-token-expiration");
  if (expiry) seen.expiresAt = parseExpiry(expiry);
  if (res.ok) return raw ? res.text() : res.status === 204 ? null : res.json();
  const detail = `${method} ${path}: ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300);
  if (res.status === 401)
    throw new GitHubError(
      "token_rejected",
      "GitHub didn't accept the token: it has expired or been revoked. Make a new one and paste it in Settings.",
      detail,
    );
  if (res.status === 403 || (res.status === 404 && method !== "GET"))
    throw new GitHubError(
      "no_write",
      `The token can't write to ${REPO_NAME}. It needs Contents: read and write on that repository.`,
      detail,
    );
  const error = new GitHubError(
    "github",
    `GitHub refused a step of the push (${res.status}). Nothing landed on main.`,
    detail,
  );
  error.status = res.status;
  throw error;
}

/**
 * Checks a pasted token: a fine-grained one that can read the repo. (GitHub doesn't tell an app a fine-grained token's
 * permissions, so write access only shows on the first push.)
 * @returns {Promise<{ last4: string, expiresAt: string|null, checkedAt: string }>}
 */
export async function checkToken(raw) {
  const token = raw.trim();
  if (!token) throw new GitHubError("empty", "Paste the token first.");
  if (/^(ghp|gho|ghu|ghs)_/.test(token))
    throw new GitHubError(
      "classic",
      `That's a classic token, which reaches every repository you have. Make a fine-grained one for ${REPO_NAME} only.`,
    );
  if (!token.startsWith("github_pat_"))
    throw new GitHubError("not_a_token", "That doesn't look like a GitHub token (they start with github_pat_).");
  const seen = {};
  try {
    await call(token, seen, "GET", "");
  } catch (e) {
    if (e.status === 404)
      throw new GitHubError(
        "no_repo",
        `The token can't see ${REPO_NAME}. Give it access to that repository.`,
        e.detail,
      );
    throw e;
  }
  return { last4: token.slice(-4), expiresAt: seen.expiresAt ?? null, checkedAt: new Date().toISOString() };
}

/**
 * Commits the changes on top of main and points the desk branch at the last commit. With `onTop`, on top of that commit
 * instead: an earlier push still landing (the desk branch's last commit), so this one goes without waiting for it, and the
 * landing run for this one moves main up past both.
 * @param {{ token: string, changes: object[], photos: object, onTop?: string }} args The waiting changes, in order (not the
 * ones in the earlier push), the Leash Log's photos, and the earlier push's last commit.
 * @returns {Promise<{ head: string, base: string, pushed: string[], skipped: { id: string, why: string }[], expiresAt: string|null }>}
 */
export async function pushChanges({ token, changes, photos, onTop }) {
  const seen = {};
  const api = (method, path, body, raw) => call(token, seen, method, path, body, raw);

  const base = onTop ?? (await api("GET", "/git/ref/heads/main")).object.sha;
  let parent = base;
  let tree = (await api("GET", `/git/commits/${base}`)).tree.sha;
  let text = await api("GET", `/contents/status.yaml?ref=${base}`, undefined, true);
  // the Leash Log's own records; a main without the file yet starts an empty one
  let desk = await api("GET", `/contents/gantry-cycles.yaml?ref=${base}`, undefined, true).catch((e) => {
    if (e.status === 404) return EMPTY_DESK;
    throw e;
  });
  // the work schedule, for the velocity: read, never written; a main without it has no shutdowns or nights off
  const schedule = await api("GET", `/contents/shift-schedule.yaml?ref=${base}`, undefined, true).catch((e) => {
    if (e.status === 404) return "";
    throw e;
  });
  // a file a newer build has written, in a format this one doesn't write: nothing is pushed (lib/format.js)
  const newer = tooNew({ status: text, desk });
  if (newer.length) throw new GitHubError("format", tooNewMessage(newer));

  const pushed = [],
    skipped = [];
  for (const change of changes) {
    let next;
    try {
      next = applyBoth({ status: text, desk, schedule }, change);
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
      skipped.push({ id: change.id, why: e.message });
      continue;
    }
    const entries = [{ path: "status.yaml", mode: "100644", type: "blob", content: next.status }];
    if (next.desk !== desk)
      entries.push({ path: "gantry-cycles.yaml", mode: "100644", type: "blob", content: next.desk });
    for (const b of photosOf(change)) {
      if (!b.photoId) continue; // already on the site
      const photo = photos[b.photoId];
      if (!photo)
        throw new GitHubError(
          "photo_missing",
          `The photo for ${b.file} isn't on this phone any more. Remove it and add it again.`,
        );
      const blob = await api("POST", "/git/blobs", { content: photo.dataUrl.split(",")[1], encoding: "base64" });
      entries.push({ path: `${PHOTOS}/${b.file}`, mode: "100644", type: "blob", sha: blob.sha });
    }
    tree = (await api("POST", "/git/trees", { base_tree: tree, tree: entries })).sha;
    parent = (
      await api("POST", "/git/commits", {
        message: change.message,
        tree,
        parents: [parent],
        author: { ...AUTHOR, date: new Date().toISOString() },
      })
    ).sha;
    text = next.status;
    desk = next.desk;
    pushed.push(change.id);
  }
  if (!pushed.length)
    throw new GitHubError("nothing_fits", "None of the waiting changes fit main as it is now. Nothing was pushed.");

  try {
    await api("PATCH", `/git/refs/heads/${BRANCH}`, { sha: parent, force: true });
  } catch (e) {
    if (e.status !== 422) throw e; // 422: the branch doesn't exist yet
    await api("POST", "/git/refs", { ref: `refs/heads/${BRANCH}`, sha: parent });
  }
  return { head: parent, base, pushed, skipped, expiresAt: seen.expiresAt ?? null };
}

/**
 * What a push goes on top of when the app isn't there to say (the check-in widget's: lib/widgetPush.js): the desk branch's last
 * commit while it's still landing, or undefined for main. Pushing on main then would drop it. A landing that failed doesn't
 * count, nor does one GitHub never started.
 */
export async function stillLanding(token) {
  const api = (path) => call(token, {}, "GET", path);
  const main = (await api("/git/ref/heads/main")).object.sha;
  const head = await api(`/git/ref/heads/${BRANCH}`).then(
    (r) => r.object.sha,
    (e) => {
      if (e.status === 404) return null; // no push has been made yet
      throw e;
    },
  );
  if (!head || head === main) return undefined;
  followWith(token, head);
  const { stage } = await pushStatus(head);
  if (stage === "landing") return head;
  if (stage !== "waiting") return undefined;
  const made = new Date((await api(`/git/commits/${head}`)).committer.date);
  return Date.now() - made < 10 * 60 * 1000 ? head : undefined;
}

/** status.yaml, gantry-cycles.yaml and shift-schedule.yaml as they are at a commit or branch. */
export async function filesAt(token, ref) {
  const read = (path) => call(token, {}, "GET", `/contents/${path}?ref=${ref}`, undefined, true);
  const orElse = (none) => (e) => {
    if (e.status === 404) return none;
    throw e;
  };
  const [status, desk, schedule] = await Promise.all([
    read("status.yaml"),
    read("gantry-cycles.yaml").catch(orElse(EMPTY_DESK)),
    read("shift-schedule.yaml").catch(orElse("")),
  ]);
  return { status, desk, schedule };
}

// The token a push was made with, kept in memory only (never stored) while that push is followed: with it GitHub allows
// 5,000 requests an hour, without it 60, shared by everything on the same network. It needs Actions: read-only to see the
// runs; without that GitHub refuses it, and the push is followed without it.
let follow = null; // { token, head }

/** Follows the push of this commit with this token. */
export function followWith(token, head) {
  follow = { token, head };
}

/** Forgets the token, when the push of this commit is no longer followed (a newer push keeps its own). */
export function stopFollowing(head) {
  if (follow?.head === head) follow = null;
}

/** Whether the push of this commit is followed with the token, so its runs can be checked more often. */
export const followingWithToken = (head) => follow?.head === head;

/**
 * How a push is going, from the site's workflow runs for its commit: first the landing (desk.yml, on the desk branch: it
 * checks the commits, builds the site and moves main up), then the deploy that starts with its "desk-pushed" event
 * (deploy.yml, on main, for the same commit: it publishes the site). One request has both. The repo is public, so the
 * token isn't needed, only welcome (see followWith).
 * @param {string} head The push's last commit.
 * @returns {Promise<{ stage: "waiting"|"landing"|"failed"|"deploying"|"live"|"deploy-failed", started?: boolean,
 *   url: string|null }>} `started`, while deploying: whether the deploy's run has begun.
 */
export async function pushStatus(head) {
  const get = (token) =>
    fetch(`${API}/actions/runs?head_sha=${head}&per_page=20`, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
  const token = follow?.head === head ? follow.token : null;
  let res;
  try {
    res = await get(token);
    // a token without Actions: read (or expired): follow without it from now on
    if (token && (res.status === 401 || res.status === 403)) {
      stopFollowing(head);
      res = await get(null);
    }
  } catch (e) {
    throw new GitHubError("offline", "GitHub couldn't be reached to check on the push.", e.message);
  }
  if (res.status === 403 || res.status === 429)
    throw new GitHubError(
      "github",
      "GitHub has had too many checks from this network for now. It'll try again shortly.",
    );
  if (!res.ok) throw new GitHubError("github", `GitHub didn't say how the push is going (${res.status}).`);
  // newest first
  const runs = (await res.json()).workflow_runs ?? [];
  const land = runs.find((r) => r.path === WORKFLOW && r.head_branch === BRANCH);
  if (!land) return { stage: "waiting", url: null };
  if (land.status !== "completed") return { stage: "landing", url: land.html_url };
  if (land.conclusion !== "success") return { stage: "failed", url: land.html_url };
  const deploy = runs.find((r) => r.path === DEPLOY && r.event === "repository_dispatch");
  if (!deploy) return { stage: "deploying", started: false, url: land.html_url };
  if (deploy.status !== "completed") return { stage: "deploying", started: true, url: deploy.html_url };
  // a deploy cancelled for a newer one is fine: the newer one is of main later on, which has these changes too
  if (deploy.conclusion === "success" || deploy.conclusion === "cancelled")
    return { stage: "live", url: deploy.html_url };
  return { stage: "deploy-failed", url: deploy.html_url };
}
