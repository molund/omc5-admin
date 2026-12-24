// The walk notes: the prompt (writingPrompt.js's walkPrompt) and reading the AI's reply (walkReply.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatPrompt, SHORT_NOTES, walkPrompt, walkTarget } from "../src/lib/writingPrompt.js";
import { parseWalkReply } from "../src/lib/walkReply.js";

const STANDARD = "Clayton Clipper construction update for Thursday, Nov. 12, 2026";

test("an update's prompt offers the standard title, the notes and the captions", () => {
  const p = walkPrompt({ kind: "update", standardTitle: STANDARD, notes: "Lots.", captions: ["The tulip", ""] });
  assert.ok(p.startsWith("Turn my walk notes into a construction update"));
  assert.ok(p.includes(`The standard title is "${STANDARD}"`));
  assert.ok(p.includes("TITLE: keep (or TITLE: the new title)"));
  assert.ok(p.includes("My notes are short. Keep everything in them"));
  assert.ok(p.includes("rewrite each one from scratch as one or two short, clear sentences"));
  assert.ok(p.includes("an extension of the story") && p.includes("nothing to do with accessibility"));
  assert.ok(p.includes("Never restate in a caption anything the summary or paragraphs say, and never restate in them"));
  assert.ok(!p.includes("saying what the photo shows"));
  assert.ok(p.includes("Captions are optional.") && p.includes("PHOTO 1: its caption, or nothing"));
  assert.ok(p.includes("You're the editor: rewrite freely"));
  assert.ok(!p.includes("keep my wording where it works") && !p.includes("leave it as I wrote it"));
  assert.ok(p.includes("A summary: the post's first paragraph, 150 characters at most"));
  assert.ok(p.includes("PHOTO 1: The tulip\nPHOTO 2: (no caption)"));
  assert.ok(p.includes("Put the whole reply in one code block"));
  assert.ok(p.endsWith("My walk notes:\n\nLots."));
});

test("a blog post's prompt always asks for a title; with no photos it has no photo lines; kept, no code block", () => {
  const p = walkPrompt({ kind: "blog", notes: "Lots.", captions: [] }, true);
  assert.ok(p.startsWith("Turn my walk notes into a blog post"));
  assert.ok(p.includes("TITLE: the title") && !p.includes("TITLE: keep"));
  assert.ok(!p.includes("PHOTO") && !p.includes("My photos") && !p.includes("caption anything"));
  assert.ok(p.includes("Reply with nothing before or after it.") && !p.includes("code block"));
});

test("a clean reply becomes the summary, paragraphs and photos in order", () => {
  const r = parseWalkReply(
    "TITLE: keep\nSUMMARY: Span 40 is hung.\nPARAGRAPH: First.\nPHOTO 2: Two.\nPARAGRAPH: Second.\nPHOTO 1: One.",
    2,
  );
  assert.equal(r.keepTitle, true);
  assert.equal(r.title, undefined);
  assert.deepEqual(r.blocks, [
    { type: "summary", text: "Span 40 is hung." },
    { type: "text", text: "First." },
    { type: "photo", n: 2, caption: "Two." },
    { type: "text", text: "Second." },
    { type: "photo", n: 1, caption: "One." },
  ]);
  assert.deepEqual(r.problems, []);
});

test("a fenced reply with bold labels, odd case and an item over two lines", () => {
  const r = parseWalkReply(
    '```text\n**TITLE:** "Clayton Clipper reaches Hwy 15"\n- **Summary**: The **big** news.\nparagraph: One line\nand more.\n```',
    0,
  );
  assert.equal(r.title, "Clayton Clipper reaches Hwy 15");
  assert.equal(r.keepTitle, false);
  assert.deepEqual(r.blocks, [
    { type: "summary", text: "The **big** news." },
    { type: "text", text: "One line and more." },
  ]);
});

test("a photo left out goes at the end; a repeat or an unknown one is reported", () => {
  const r = parseWalkReply("SUMMARY: S.\nPHOTO 1: A.\nPHOTO 1: Again.\nPHOTO 3: Who?", 2);
  assert.deepEqual(r.blocks.slice(1), [
    { type: "photo", n: 1, caption: "A." },
    { type: "photo", n: 2, caption: null },
  ]);
  assert.equal(r.problems.length, 3);
});

test("an empty caption stays empty, and isn't replaced with the walk's own", () => {
  const r = parseWalkReply("SUMMARY: S.\nPHOTO 1:\nPARAGRAPH: P.\nPHOTO 2: (no caption)", 2);
  assert.deepEqual(r.blocks.slice(1), [
    { type: "photo", n: 1, caption: "" },
    { type: "text", text: "P." },
    { type: "photo", n: 2, caption: "" },
  ]);
  assert.deepEqual(r.problems, []);
});

test("no summary is a problem", () => {
  const r = parseWalkReply("TITLE: keep\nPARAGRAPH: Only this.", 0);
  assert.deepEqual(r.problems, ["The reply has no SUMMARY line."]);
});

test("the post's length slides with the notes': more notes, more cut, at most 120 words", () => {
  const targets = [80, 120, 160, 200, 300, 1000].map(walkTarget);
  assert.deepEqual(targets, [60, 85, 100, 120, 120, 120]);
  assert.equal(walkTarget(50), 40);
  for (let w = 1; w < 400; w++) assert.ok(walkTarget(w + 1) >= walkTarget(w), `shorter at ${w + 1}`);
});

test("short notes are kept whole; longer ones get a word count and are cut to what's interesting", () => {
  const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
  const short = walkPrompt({ kind: "update", standardTitle: STANDARD, notes: words(SHORT_NOTES), captions: [] });
  assert.ok(short.includes("My notes are short. Keep everything in them"));
  assert.ok(!short.includes("Keep the post to about") && !short.includes("Boring, so leave it out"));
  const long = walkPrompt({ kind: "update", standardTitle: STANDARD, notes: words(160), captions: [] });
  assert.ok(long.includes("Keep the post to about 100 words, not counting the title or captions"));
  assert.ok(long.includes("Boring, so leave it out unless it's unusual: the routine steps of the gantry's cycle"));
  assert.ok(walkPrompt({ kind: "blog", notes: words(80), captions: [] }).includes("about 60 words"));
});

test("the chat's rules: the AI orders the photos and writes every caption, and each reply is the whole post", () => {
  const p = chatPrompt({ kind: "update", standardTitle: STANDARD, notes: "Lots.", photoCount: 2 });
  assert.ok(p.startsWith("We're writing a construction update"));
  assert.ok(p.includes(`The standard title is "${STANDARD}"`));
  assert.ok(p.includes("no particular order") && p.includes('"Photo n:" label'));
  assert.ok(p.includes("I don't write captions: write them from what you see in the photo"));
  assert.ok(p.includes("an extension of the story") && p.includes("nothing to do with accessibility"));
  assert.ok(p.includes("Never restate in a caption anything the summary or paragraphs say"));
  assert.ok(p.includes("Captions are optional."));
  assert.ok(p.includes("don't guess what something is"));
  assert.ok(p.includes("reply with the whole post again") && p.includes("unless I ask you to leave one out"));
  assert.ok(p.includes("NOTE: only if you need to tell me something"));
  assert.ok(p.endsWith("Reply with nothing before or after it."));
});

test("the chat's rules with no photos have no photo lines", () => {
  const p = chatPrompt({ kind: "blog", notes: "Lots.", photoCount: 0 });
  assert.ok(p.includes("TITLE: the title") && !p.includes("PHOTO") && !p.includes("caption"));
});

test("a chat reply's note is kept apart, and a photo it leaves out is just left out", () => {
  const r = parseWalkReply("NOTE: Is that the short support?\nTITLE: keep\nSUMMARY: S.\nPHOTO 2: Two.", 2, {
    leaveOut: true,
  });
  assert.equal(r.note, "Is that the short support?");
  assert.deepEqual(r.blocks, [
    { type: "summary", text: "S." },
    { type: "photo", n: 2, caption: "Two." },
  ]);
  assert.deepEqual(r.problems, []);
});
