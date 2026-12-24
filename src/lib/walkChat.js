// Write with AI's chat (components/WalkNotes.js), without the screen: the chat as it's saved in the draft, the conversation
// sent to the model, and a reply's post turned into the editor's blocks.
import { withPhotos } from "../services/openrouter.js";
import { slugify } from "./titles.js";

export const emptyWalk = () => ({ messages: [], draft: { text: "", photoIds: [] } });

/**
 * A walk as the chat: its `messages` ({ role: "user", text, photoIds } or { role: "assistant", text, model, cost }) and
 * the `draft` being written. One saved before the chat (notes and photos as blocks) becomes its first message, still
 * unsent.
 */
export function chatOf(walk) {
  if (walk?.messages) return walk;
  const blocks = walk?.blocks ?? [];
  return {
    messages: [],
    draft: { text: blocks[0]?.text ?? "", photoIds: blocks.map((b) => b.photoId).filter(Boolean) },
  };
}

/** The photos sent so far, in the order they were sent: Photo 1 is the first. */
export const sentPhotos = (messages) => messages.flatMap((m) => m.photoIds ?? []);

/** Every photo in the chat, sent or not. */
export function walkPhotoIds(walk) {
  const c = chatOf(walk);
  return [...sentPhotos(c.messages), ...c.draft.photoIds];
}

const photoIds = (blocks) => blocks.map((b) => b.photoId).filter(Boolean);

/** After filling in: the old blocks' photos that neither the new blocks nor the chat use any more, to drop. */
export function unusedPhotos(old, next, walk) {
  const used = new Set([...photoIds(next), ...walkPhotoIds(walk)]);
  return photoIds(old).filter((id) => !used.has(id));
}

/** Every photo of the post and its chat, for Clear. */
export const allPhotos = (blocks, walk) => [...new Set([...photoIds(blocks), ...walkPhotoIds(walk)])];

/**
 * The conversation for the model: the rules, then each message, Mike's with his photos (the small copy made for the AI
 * when there is one), labelled with their numbers. A photo no longer on the device is left out.
 * @param {string} system The rules (writingPrompt.js's chatPrompt).
 * @param {object[]} messages
 * @param {Record<string, { aiUrl?: string, dataUrl: string }>} photos The desk's photos, by photoId.
 */
export function conversation(system, messages, photos) {
  const all = sentPhotos(messages);
  return [
    { role: "system", content: system },
    ...messages.map((m) =>
      m.role === "assistant"
        ? { role: "assistant", content: m.text }
        : {
            role: "user",
            content: withPhotos(
              m.text,
              (m.photoIds ?? [])
                .map((id) => ({ n: all.indexOf(id) + 1, url: photos[id]?.aiUrl ?? photos[id]?.dataUrl }))
                .filter((p) => p.url),
            ),
          },
    ),
  ];
}

/** The chat as text, for the kept prompts (promptLog.js): the photos only as their numbers. */
export function transcript(system, messages) {
  const all = sentPhotos(messages);
  return [
    system,
    ...messages.map((m) =>
      m.role === "assistant"
        ? `AI:\n${m.text}`
        : `ME:\n${[m.text, ...(m.photoIds ?? []).map((id) => `[Photo ${all.indexOf(id) + 1}]`)].filter(Boolean).join("\n")}`,
    ),
  ].join("\n\n");
}

/**
 * A reply's post (walkReply.js's parseWalkReply) as the editor's blocks: each photo by its photoId, named from its caption
 * (or the summary) with the day first, and a name no other photo has.
 * @param {object} post
 * @param {string[]} sent The photos sent, in order (sentPhotos).
 * @param {{ day: string, taken: Set<string>, stamp: string }} names `taken`: every photo name already used.
 */
export function postBlocks(post, sent, { day, taken, stamp }) {
  const used = new Set(taken);
  const name = (caption) => {
    const words =
      slugify(caption || post.blocks[0].text || "photo")
        .split("-")
        .slice(0, 6)
        .join("-") || "photo";
    let file = `${day}-${words}.jpg`,
      i = 2;
    while (used.has(file)) file = `${day}-${words}-${i++}.jpg`;
    used.add(file);
    return file;
  };
  return post.blocks.map((b, i) =>
    b.type === "photo"
      ? { type: "photo", photoId: sent[b.n - 1], file: name(b.caption), caption: b.caption ?? "" }
      : b.type === "text"
        ? { ...b, k: `w${stamp}-${i}` }
        : b,
  );
}
