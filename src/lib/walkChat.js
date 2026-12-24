// Write with AI's chat (components/WalkNotes.js), without the screen: the chat as it's saved in the draft, the conversation
// sent to the model, and a reply's post turned into the editor's blocks.
import { withPhotos } from "../services/openrouter.js";
import { slugify } from "./titles.js";

export const emptyWalk = () => ({ messages: [], draft: { text: "", photoIds: [] } });

/**
 * A walk as the chat: its `messages` ({ role: "user", text, photoIds } or { role: "assistant", text, model, cost }) and
 * the `draft` being written. A chat about a post that already had text has it as it was then as `start` ({ title,
 * blocks }), which the model is given, from the first message on. One saved before the chat (notes and photos as blocks)
 * becomes its first message, still unsent.
 */
export function chatOf(walk) {
  if (walk?.messages) return walk;
  const blocks = walk?.blocks ?? [];
  return {
    messages: [],
    draft: { text: blocks[0]?.text ?? "", photoIds: blocks.map((b) => b.photoId).filter(Boolean) },
  };
}

/** The photos of the post the chat started from, as its blocks. */
export const startPhotos = (start) => (start?.blocks ?? []).filter((b) => b.type === "photo");

/**
 * The chat's photos in the order the model knows them, Photo 1 first: the ones in the post it started from, then the ones
 * sent. Each is its photoId, or its file name for one already saved with the post.
 */
export const sentPhotos = (messages, start) => [
  ...startPhotos(start).map((b) => b.photoId ?? b.file),
  ...messages.flatMap((m) => m.photoIds ?? []),
];

/** Every photo in the chat, sent or not. */
export function walkPhotoIds(walk) {
  const c = chatOf(walk);
  return [...photoIds(c.start?.blocks ?? []), ...sentPhotos(c.messages), ...c.draft.photoIds];
}

const photoIds = (blocks) => blocks.map((b) => b.photoId).filter(Boolean);

/** After filling in: the old blocks' photos that neither the new blocks nor the chat use any more, to drop. */
export function unusedPhotos(old, next, walk) {
  const used = new Set([...photoIds(next), ...walkPhotoIds(walk)]);
  return photoIds(old).filter((id) => !used.has(id));
}

/** Every photo of the post and its chat, for Clear. */
export const allPhotos = (blocks, walk) => [...new Set([...photoIds(blocks), ...walkPhotoIds(walk)])];

/** The post the chat started from in the replies' own format, for the prompt: { title, text, photoCount }. */
export function startPost(start) {
  if (!start) return undefined;
  let n = 0;
  const lines = start.blocks.map((b) => {
    if (b.type === "photo") return `PHOTO ${++n}: ${b.caption ?? ""}`.trim();
    return b.text.trim() && `${b.type === "summary" ? "SUMMARY" : "PARAGRAPH"}: ${b.text.trim()}`;
  });
  const title = start.title?.trim();
  return { title, text: [title && `TITLE: ${title}`, ...lines].filter(Boolean).join("\n"), photoCount: n };
}

/** A reply's post (parseWalkReply's) with the title it started with, when the reply keeps it or has none. */
export function withStartTitle(post, start, standardTitle) {
  const title = start?.title?.trim();
  if (!title || (post.title && !post.keepTitle)) return post;
  // an update's date title stays the standard one, so it still follows the time stamp
  return title === standardTitle ? { ...post, keepTitle: true } : { ...post, title, keepTitle: false };
}

/**
 * The conversation for the model: the rules, then each message, Mike's with his photos (the small copy made for the AI
 * when there is one), labelled with their numbers. A photo no longer on the device is left out. The photos of the post it
 * started from go with the first message, when they're on the device: ones already on the site aren't.
 * @param {string} system The rules (writingPrompt.js's chatPrompt).
 * @param {object[]} messages
 * @param {Record<string, { aiUrl?: string, dataUrl: string }>} photos The desk's photos, by photoId.
 * @param {object} [start] The post it started from.
 */
export function conversation(system, messages, photos, start) {
  const all = sentPhotos(messages, start);
  return [
    { role: "system", content: system },
    ...messages.map((m, i) =>
      m.role === "assistant"
        ? { role: "assistant", content: m.text }
        : {
            role: "user",
            content: withPhotos(
              m.text,
              [...(i ? [] : photoIds(start?.blocks ?? [])), ...(m.photoIds ?? [])]
                .map((id) => ({ n: all.indexOf(id) + 1, url: photos[id]?.aiUrl ?? photos[id]?.dataUrl }))
                .filter((p) => p.url),
            ),
          },
    ),
  ];
}

/** The chat as text, for the kept prompts (promptLog.js): the photos only as their numbers. */
export function transcript(system, messages, start) {
  const all = sentPhotos(messages, start);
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
 * (or the summary) with the day first, and a name no other photo has. One of the post it started from stays as it was
 * saved, with the reply's caption.
 * @param {object} post
 * @param {string[]} sent The chat's photos, in order (sentPhotos).
 * @param {{ day: string, taken: Set<string>, stamp: string }} names `taken`: every photo name already used.
 * @param {object} [start] The post it started from.
 */
export function postBlocks(post, sent, { day, taken, stamp }, start) {
  const had = startPhotos(start);
  const used = new Set([...taken, ...had.map((b) => b.file)]);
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
    b.type === "photo" && had[b.n - 1]
      ? { ...had[b.n - 1], caption: b.caption ?? "" }
      : b.type === "photo"
        ? { type: "photo", photoId: sent[b.n - 1], file: name(b.caption), caption: b.caption ?? "" }
        : b.type === "text"
          ? { ...b, k: `w${stamp}-${i}` }
          : b,
  );
}
