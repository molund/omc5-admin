// What claude.web.js gives the Leash Log in the Claude app, for the phone. There's no Claude app around the Leash Log here: no
// capabilities (so no saving into an outbox), and the Leash Log's copy of status.yaml is read straight from main on GitHub, and
// looked at again every minute (state/desk.js). The repo is public, so no token is needed. The last copy read is kept, so
// the Leash Log still opens when the phone is offline.
import deskConfig from "../../desk.config.json";
import { fileAt, mainCommit } from "../services/mainFiles.js";
import { load, save } from "./storage";

/** No Claude capabilities on the phone. */
export const capability = () => Promise.resolve(null);

export const config = () => deskConfig;

// the copy last read, so status.yaml and copy.json (read one after the other) describe the same commit
let latest = null;

/**
 * main's status.yaml, gantry-cycles.yaml and shift-schedule.yaml, at the commit main is on now (so a file a cache is behind on can't be mixed with a
 * newer commit's name), read again only when main has moved. When GitHub can't be reached, the last copy kept on the
 * phone. A main without gantry-cycles.yaml or shift-schedule.yaml has none.
 */
async function readMain() {
  try {
    const sha = await mainCommit();
    // main hasn't moved: the same copy, as of now
    const same = latest?.meta.commit === sha ? latest : load("copy", null)?.meta?.commit === sha ? load("copy") : null;
    if (same) {
      const copy = { ...same, meta: { ...same.meta, syncedAt: new Date().toISOString() } };
      save("copy", copy);
      return copy;
    }
    const text = await fileAt(sha, "status.yaml");
    const desk = await fileAt(sha, "gantry-cycles.yaml").catch(() => null);
    const schedule = await fileAt(sha, "shift-schedule.yaml").catch(() => null);
    const copy = { text, desk, schedule, meta: { commit: sha, syncedAt: new Date().toISOString() } };
    save("copy", copy);
    return copy;
  } catch (e) {
    const kept = load("copy", null);
    if (kept) return kept;
    throw e;
  }
}

/**
 * The Leash Log's files: status.yaml, gantry-cycles.yaml, shift-schedule.yaml and copy.json (where they came from). There's no
 * pushed.json on the phone.
 */
export async function ownFile(path) {
  if (path === "status.yaml") {
    latest = await readMain();
    return latest.text;
  }
  if (path === "gantry-cycles.yaml") {
    const desk = (latest ?? (await readMain())).desk;
    if (desk == null) throw new Error("main has no gantry-cycles.yaml");
    return desk;
  }
  if (path === "shift-schedule.yaml") {
    const schedule = (latest ?? (await readMain())).schedule;
    if (schedule == null) throw new Error("main has no shift-schedule.yaml");
    return schedule;
  }
  if (path === "copy.json") return JSON.stringify((latest ?? (await readMain())).meta);
  throw new Error(`${path} isn't on the phone`);
}
