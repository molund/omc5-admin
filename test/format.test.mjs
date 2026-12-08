// The files' format versions: reading the number, stamping it, and finding files a newer build has written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FORMAT_COMMENT, WRITES, formatOf, stampFormat, tooNew, tooNewMessage } from "../src/lib/format.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const STATUS = readFileSync(here("./fixtures/status.yaml"), "utf8");

test("a file with no format: line is format 0", () => {
  assert.equal(formatOf(STATUS), 0);
  assert.equal(formatOf(""), 0);
  assert.equal(formatOf(undefined), 0);
});

test("the format: line is read, quoted or not, only at the top level", () => {
  assert.equal(formatOf("format: 3\nspan: 4\n"), 3);
  assert.equal(formatOf('span: 4\nformat: "12"\n'), 12);
  assert.equal(formatOf("notes:\n  format: 5\n"), 0);
});

test("stamping puts the line, with its comment, just before the first top-level key", () => {
  const out = stampFormat(STATUS, 1);
  const lines = out.split("\n");
  const at = lines.indexOf("format: 1");
  assert.equal(lines[at - 1], FORMAT_COMMENT);
  assert.match(lines[at + 1], /^updated:/);
  assert.equal(formatOf(out), 1);
  // everything else is as it was
  assert.equal(lines.filter((_, i) => i !== at && i !== at - 1).join("\n"), STATUS);
});

test("stamping again replaces the number, and adds nothing", () => {
  const once = stampFormat(STATUS, 1);
  assert.equal(stampFormat(once, 1), once);
  const twice = stampFormat(once, 2);
  assert.equal(formatOf(twice), 2);
  assert.equal(twice.split("\n").length, once.split("\n").length);
});

test("a file with no keys gets the line at the end", () => {
  assert.equal(stampFormat("# just a comment\n", 1), `# just a comment\n${FORMAT_COMMENT}\nformat: 1\n`);
});

test("only files in a newer format than this build writes are too new", () => {
  const at = (n) => `format: ${n}\n`;
  assert.deepEqual(tooNew({ status: STATUS, desk: "" }), []);
  assert.deepEqual(tooNew({ status: at(WRITES["status.yaml"]), desk: at(WRITES["gantry-cycles.yaml"]) }), []);
  const found = tooNew({ status: at(WRITES["status.yaml"] + 1), desk: at(WRITES["gantry-cycles.yaml"]) });
  assert.deepEqual(found, [{ file: "status.yaml", has: WRITES["status.yaml"] + 1, writes: WRITES["status.yaml"] }]);
  assert.match(tooNewMessage(found), /status\.yaml is in format \d+ \(this build writes \d+\).*Update the Leash Log/);
});
