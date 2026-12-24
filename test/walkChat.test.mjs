// Write with AI's chat without the screen (src/lib/walkChat.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allPhotos,
  chatOf,
  conversation,
  postBlocks,
  sentPhotos,
  startPost,
  transcript,
  unusedPhotos,
  withStartTitle,
} from "../src/lib/walkChat.js";
import { chatPrompt } from "../src/lib/writingPrompt.js";
import { parseWalkReply } from "../src/lib/walkReply.js";

const messages = [
  { role: "user", text: "Notes.", photoIds: ["a", "b"] },
  { role: "assistant", text: "SUMMARY: S.", model: "m", cost: 0.001 },
  { role: "user", text: "", photoIds: ["c"] },
];
const photos = { a: { aiUrl: "data:a-small", dataUrl: "data:a" }, b: { dataUrl: "data:b" } };

test("a walk saved before the chat becomes its unsent first message", () => {
  const old = {
    blocks: [
      { type: "summary", text: "Notes." },
      { type: "photo", photoId: "p1", caption: "" },
    ],
    reply: "",
  };
  assert.deepEqual(chatOf(old), { messages: [], draft: { text: "Notes.", photoIds: ["p1"] } });
  assert.deepEqual(chatOf(undefined), { messages: [], draft: { text: "", photoIds: [] } });
});

test("the conversation numbers the photos across the chat, prefers the small copy, and leaves out a missing one", () => {
  const c = conversation("Rules", messages, photos);
  assert.deepEqual(c[0], { role: "system", content: "Rules" });
  assert.deepEqual(c[1].content, [
    { type: "text", text: "Notes." },
    { type: "text", text: "Photo 1:" },
    { type: "image_url", image_url: { url: "data:a-small" } },
    { type: "text", text: "Photo 2:" },
    { type: "image_url", image_url: { url: "data:b" } },
  ]);
  assert.deepEqual(c[2], { role: "assistant", content: "SUMMARY: S." });
  // photo c isn't on the device: an empty message with no photos is just its text
  assert.equal(c[3].content, "");
  assert.equal(
    transcript("Rules", messages),
    "Rules\n\nME:\nNotes.\n[Photo 1]\n[Photo 2]\n\nAI:\nSUMMARY: S.\n\nME:\n[Photo 3]",
  );
});

test("a reply's post becomes blocks, its photos named from their captions and never clashing", () => {
  const post = parseWalkReply("SUMMARY: Span 50 has a head start.\nPHOTO 2: Four segments on the tower.\nPHOTO 1:", 2, {
    leaveOut: true,
  });
  const blocks = postBlocks(post, ["a", "b"], {
    day: "2026-12-19",
    taken: new Set(["2026-12-19-four-segments-on-the-tower.jpg"]),
    stamp: "x",
  });
  assert.deepEqual(blocks, [
    { type: "summary", text: "Span 50 has a head start." },
    {
      type: "photo",
      photoId: "b",
      file: "2026-12-19-four-segments-on-the-tower-2.jpg",
      caption: "Four segments on the tower.",
    },
    { type: "photo", photoId: "a", file: "2026-12-19-span-50-has-a-head-start.jpg", caption: "" },
  ]);
});

test("filling in keeps the chat's photos, and Clear drops them too", () => {
  const walk = { messages, draft: { text: "", photoIds: ["d"] } };
  const old = [
    { type: "photo", photoId: "a" },
    { type: "photo", photoId: "z" },
  ];
  assert.deepEqual(unusedPhotos(old, [], walk), ["z"]);
  assert.deepEqual(allPhotos(old, walk), ["a", "z", "b", "c", "d"]);
});

const start = {
  title: "Span 50 at last",
  blocks: [
    { type: "summary", text: "It's up." },
    { type: "photo", file: "old.jpg", caption: "The tower." },
    { type: "text", text: "" },
    { type: "text", text: "More later." },
    { type: "photo", photoId: "p", file: "new.jpg", caption: "" },
  ],
};

test("a chat about an existing post gives the model the post, and asks it to change only what's asked", () => {
  const post = startPost(start);
  assert.equal(
    post.text,
    "TITLE: Span 50 at last\nSUMMARY: It's up.\nPHOTO 1: The tower.\nPARAGRAPH: More later.\nPHOTO 2:",
  );
  const args = { kind: "update", standardTitle: "Dec. 24", notes: "Shorter", photoCount: 2 };
  const prompt = chatPrompt({ ...args, post });
  assert.ok(prompt.includes(post.text));
  assert.match(prompt, /Change only what I ask for/);
  assert.doesNotMatch(prompt, /My notes are short|rewrite freely|TITLE: keep|My new photos/);
  assert.match(chatPrompt({ ...args, photoCount: 3, post }), /My new photos/);
  assert.equal(startPost(undefined), undefined);
});

test("an existing post's photos come first, keep their files, and stay on the device while the chat has them", () => {
  const sent = sentPhotos(messages, start);
  assert.deepEqual(sent, ["old.jpg", "p", "a", "b", "c"]);
  const content = conversation("Rules", messages, { ...photos, p: { dataUrl: "data:p" } }, start)[1].content;
  assert.deepEqual(
    content.filter((x) => x.type === "text").map((x) => x.text),
    ["Notes.", "Photo 2:", "Photo 3:", "Photo 4:"],
  );
  const reply = parseWalkReply("SUMMARY: S.\nPHOTO 3: A girder.\nPHOTO 1: The tower, again.\nPHOTO 2:", 5, {
    leaveOut: true,
  });
  const blocks = postBlocks(reply, sent, { day: "2026-12-24", taken: new Set(), stamp: "x" }, start);
  assert.deepEqual(blocks.slice(1), [
    { type: "photo", photoId: "a", file: "2026-12-24-a-girder.jpg", caption: "A girder." },
    { type: "photo", file: "old.jpg", caption: "The tower, again." },
    { type: "photo", photoId: "p", file: "new.jpg", caption: "" },
  ]);
  assert.deepEqual(unusedPhotos(start.blocks, [], { start, messages, draft: { text: "", photoIds: [] } }), []);
});

test("a reply that keeps the title, or leaves it out, keeps the post's own", () => {
  const read = (text, s = start) => withStartTitle(parseWalkReply(text, 0), s, "Dec. 24");
  assert.equal(read("TITLE: keep\nSUMMARY: S.").title, "Span 50 at last");
  assert.equal(read("TITLE: keep\nSUMMARY: S.").keepTitle, false);
  assert.equal(read("SUMMARY: S.").title, "Span 50 at last");
  assert.equal(read("TITLE: Other\nSUMMARY: S.").title, "Other");
  // the date title stays the standard one
  assert.equal(read("SUMMARY: S.", { ...start, title: "Dec. 24" }).keepTitle, true);
  assert.equal(read("TITLE: keep\nSUMMARY: S.", null).keepTitle, true);
});
