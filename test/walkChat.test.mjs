// Write with AI's chat without the screen (src/lib/walkChat.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { allPhotos, chatOf, conversation, postBlocks, transcript, unusedPhotos } from "../src/lib/walkChat.js";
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
