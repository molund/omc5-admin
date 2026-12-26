// Reading main on GitHub without a token (the repo is public), for the app (platform/claude.native.js) and for the check-in
// widget when it refreshes itself (lib/widgetRefresh.js).
import deskConfig from "../../desk.config.json";

const [, OWNER, REPO] = deskConfig.repoUrl.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/);
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;

async function get(url, accept) {
  const res = await fetch(url, { headers: { Accept: accept, "X-GitHub-Api-Version": "2022-11-28" } });
  if (!res.ok) throw new Error(`GitHub said ${res.status}`);
  return res.text();
}

// The Leash Log looks at main every minute, so the look avoids GitHub's API, which allows only 60 requests an hour without a
// token (counting even an "unchanged" answer): main's commit comes from git's own list of the repo's branches (a few
// hundred bytes), and a file at a commit from raw.githubusercontent.com. Either falls back to the API if it fails.

/** The commit main is on now. */
export async function mainCommit() {
  try {
    const res = await fetch(`https://github.com/${OWNER}/${REPO}.git/info/refs?service=git-upload-pack`);
    const sha = res.ok && (await res.text()).match(/([0-9a-f]{40}) refs\/heads\/main\b/)?.[1];
    if (sha) return sha;
  } catch {
    // the API below
  }
  return (await get(`${API}/commits/main`, "application/vnd.github.sha")).trim();
}

/** A file as it is at a commit. */
export async function fileAt(sha, path) {
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${OWNER}/${REPO}/${sha}/${path}`);
    if (res.ok) return res.text();
  } catch {
    // the API below
  }
  return get(`${API}/contents/${path}?ref=${sha}`, "application/vnd.github.raw+json");
}
