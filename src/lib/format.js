// The format of the files the Leash Log writes. Each written file carries a top-level `format: N`, and every push stamps it
// with the number this build writes. A build that finds a higher number on main than its own is older than the build that
// last wrote the file, so it won't push: it could write the file in a form that's no longer right. Reading is never
// blocked. See README.md, "Format versions".

/**
 * The format this build writes each file in. Bump a file's number in the same commit as a change that an older build would
 * get wrong when it writes the file (a new field it would drop, a renamed one, a different shape). A change an older build
 * still writes correctly leaves it alone.
 */
export const WRITES = { "status.yaml": 1, "gantry-cycles.yaml": 1 };

const FORMAT_LINE = /^format:\s*"?(\d+)"?\s*$/m;
export const FORMAT_COMMENT =
  "# the Leash Log's format for this file (its README, \"Format versions\"); a build that writes an older one won't push";

/** A file's format: its top-level `format:` as a whole number, 0 when it has none. */
export function formatOf(text) {
  const m = String(text ?? "").match(FORMAT_LINE);
  return m ? Number(m[1]) : 0;
}

/**
 * The text with its `format:` set to `n`: the line replaced where there is one, or else put, with its comment, just before
 * the first top-level key (at the end when there's none).
 */
export function stampFormat(text, n) {
  if (FORMAT_LINE.test(text)) return text.replace(FORMAT_LINE, `format: ${n}`);
  const lines = text.split("\n");
  let at = lines.findIndex((l) => /^[A-Za-z][A-Za-z_-]*:/.test(l));
  if (at < 0) at = lines.length - (lines.at(-1) === "" ? 1 : 0);
  lines.splice(at, 0, FORMAT_COMMENT, `format: ${n}`);
  return lines.join("\n");
}

/**
 * The files written in a newer format than this build writes, which it mustn't push over.
 * @param {{ status?: string, desk?: string }} files status.yaml and gantry-cycles.yaml
 * @returns {{ file: string, has: number, writes: number }[]}
 */
export function tooNew({ status, desk }) {
  return [
    ["status.yaml", status],
    ["gantry-cycles.yaml", desk],
  ]
    .map(([file, text]) => ({ file, has: formatOf(text), writes: WRITES[file] }))
    .filter((f) => f.has > f.writes);
}

/** What to tell Mike when tooNew found files: why nothing can be pushed, and what to do. */
export function tooNewMessage(found) {
  const which = found.map((f) => `${f.file} is in format ${f.has} (this build writes ${f.writes})`).join(", and ");
  return `A newer build of the Leash Log has written to main: ${which}. Update the Leash Log on this device to push.`;
}
