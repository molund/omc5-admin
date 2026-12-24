// The prompt a field's sparkle icon copies, to paste into Claude or Copilot, and Write with AI's chat (chatPrompt), which
// turns notes and photos from a walk into a whole update or blog post. The style rules started as the "Writing style"
// section of molund/omc5's AGENTS.md, but they're these prompts' own now.

export const WRITES_INTRO = "a blog intro paragraph";
export const WRITES_SECONDARY = "a blog secondary paragraph";
export const WRITES_FOLLOW_UP = "an addendum to the blog post below";
export const WRITES_CAPTION = "a photo caption";

/** Where the text being written sits in its post's context. */
export const HERE = "▶ HERE";

const blockLine = (b) => (b.type === "photo" ? b.caption.trim() && `[Photo: ${b.caption.trim()}]` : b.text.trim());
const titleLine = (title) => title?.trim() && `Title: ${title.trim()}`;

/** A whole post's title and blocks as lines of text, for a prompt's context. Empty ones are left out. */
export const postLines = (title, blocks) => [titleLine(title), ...blocks.map(blockLine)].filter(Boolean);

/**
 * The post around the block being written, with HERE where it goes.
 * @param {object} c
 * @param {string} [c.title]
 * @param {object[]} c.blocks
 * @param {number} c.at The block being written.
 * @param {string[]} [c.above] Lines before the post: for an addendum, the update it goes under and its other addendums.
 * @param {string} [c.heading] A line before the blocks ("This addendum:").
 * @returns {string}
 */
export function postContext({ title, blocks, at, above = [], heading }) {
  const own = blocks.map((b, i) => (i === at ? HERE : blockLine(b)));
  return [...above, heading, titleLine(title), ...own].filter(Boolean).join("\n\n");
}

const ABOUT =
  "my personal blog about the Clayton Clipper, the gantry building the SkyTrain extension along Fraser Highway";

const VOICE = `Keep my voice: first person, casual, with whatever opinions and jokes are already there. It should sound like me on a good day, not a news report or a press release. Fix spelling and grammar, but keep my wording where it works.`;

const NO_INVENTION = `Don't add anything I didn't say: no new facts, numbers, reasons, feelings or opinions, and no wrap-up sentence. If something's unclear, leave it as I wrote it rather than guessing.`;

const STYLE_GUIDE = `- Spans: lowercase, "span 50"; capitalised only at the start of a sentence.
- Girders: a precast concrete or steel one connecting two supports is a "girder", never a "span" or "beam"; use the span's number only to say where it goes ("both precast concrete girders for span 34").
- Don't call a span "complete": say what happened ("all the segments for span 38 are hung").
- Titles: sentence case ("The curious case of Clayton Clipper span 50").
- Gantries: the full name first, with "the" whenever the name is the gantry itself, in titles too ("the Clayton Clipper is post-tensioning", "The Surrey Sprinter hangs its first span"); no "the" when the name describes another noun ("Clayton Clipper span 50", "Clayton Clipper construction update"). Then "the Sprinter" or "the gantry". Never "the Clipper": to shorten "Clayton Clipper", say "the gantry". "The gantry" on its own means the Clayton Clipper.
- Pillar, support, tulip, hammerhead, bent: use the word as written.
- Supports: "where spans 70 and 71 meet" in the text; "70/71" is fine in titles. Two numbers with a slash are a support only when they're consecutive, like 70/71. When the second number is 105 or more, it's how far along the route the gantry is, not a support: "span 39/105" means span 39 of 105.
- Roads and places: keep them as I wrote them ("Hwy 15" stays "Hwy 15"), except that "Highway" and "Hwy" are always capitalised before 15, 10 or 1A ("highway 15" becomes "Highway 15", "hwy 10" becomes "Hwy 10", "highway 1a" becomes "Highway 1A"). Numbered streets have no "th": "176 St".
- SkyTrain: always "SkyTrain", never "Skytrain".
- Stations: the official names ("Green Timbers Station", "Hillcrest-184 Street Station").
- Times: "AM" and "PM"; posts show the date only.`;

// my bold kept but none added (that's the Bold button's job), and a link only to an address in my own text, so a model
// can't make one up
const MARKDOWN = `write links as [text](url) and bold as **text**, and no other markdown. Keep my bold as it is, but don't add any. Only link to web addresses that are in my text: you can turn one into a [text](url) link, but never add a link to anything else. Don't add escape characters: never put a backslash before _, *, [, ], ( or ), in a link's address or anywhere else.`;

// what a caption is for, in both prompts: more of the story, never a repeat of the body or a description of the picture
const CAPTION_JOB = `A caption accompanies the body as an extension of the story: it adds something the summary and paragraphs don't say. Captions have nothing to do with accessibility and aren't alt text, so don't describe what anyone can already see in the photo.`;

const REPLY_TWICE = `Return it twice: first as readable text, then as a code block with no formatting. Each version must be one paragraph with no line breaks.

In the code block, ${MARKDOWN}`;

const REPLY_ALONE = `Reply with the edited paragraph only: one paragraph with no line breaks, and nothing before or after it.

In it, ${MARKDOWN}`;

/**
 * @param {string} writes What to turn the text into: "a blog intro paragraph", say.
 * @param {string} text The field's text.
 * @param {object} [context] The rest of the post, as postContext's inputs, when the text is part of one.
 * @param {boolean} [alone] Ask for the paragraph alone (links and bold allowed), for the kept prompts (promptLog.js), instead of twice
 *   with a code block, which is only there to make copying easy in the Gemini and Copilot iPhone apps.
 * @returns {string}
 */
export function writingPrompt(writes, text, context, alone = false) {
  const post = context && postContext(context);
  const around =
    post && post !== HERE
      ? `Here's the rest of the post, for context. Don't rewrite it; just make my text fit where it goes (marked ${HERE}). Lines like [Photo: …] are photo captions. Keep the whole post concise by saying each thing only once, in the body or in a caption, never both: if my text repeats something the rest of the post already says, cut the repeat. If that would leave nothing, just tidy my text.\n\n${post}\n\n`
      : "";
  const caption = writes === WRITES_CAPTION;
  return `Tidy this up into ${writes} for ${ABOUT}.

${VOICE}

${NO_INVENTION}
${caption ? `\n${CAPTION_JOB} Keep it to one or two short sentences.\n` : ""}
Style:

${STYLE_GUIDE}

${around}${alone ? REPLY_ALONE : REPLY_TWICE}

Here's my text:

${text}`;
}

// Write with AI cuts the notes down, not tidies them, so its prompt doesn't ask for my wording to be kept as the sparkle one does
const WALK_VOICE = `Write it in my voice: first person, casual, with my opinions and jokes where they're good. It should sound like me on a good day, not a news report or a press release.`;
const WALK_REWRITE = ` You're the editor: rewrite freely, as long as it still sounds like me.`;

const WALK_NO_INVENTION = `Don't add anything I didn't say: no new facts, numbers, reasons, feelings or opinions, and no wrap-up sentence. Cutting is fine; inventing isn't.`;

/** Notes this short are kept whole, only tidied: there's nothing to cut. */
export const SHORT_NOTES = 30;

const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;

/**
 * How long the post should be, in words (summary and paragraphs), for notes of `words` words: a curve that cuts more the
 * more there is, 200 × (1 − e^(−words / 225)), to the nearest 5 and at most 120. 80 words of notes make about 60, 120 about
 * 85, 160 about 100, and 200 or more 120.
 */
export function walkTarget(words) {
  const curve = 200 * (1 - Math.exp(-words / 225));
  return Math.min(120, Math.max(5, Math.round(curve / 5) * 5));
}

// what to keep: short notes whole, longer ones cut to the most interesting things, to a length that slides with theirs
function lengthRule(notes, photos) {
  const words = wordCount(notes);
  if (words <= SHORT_NOTES)
    return `My notes are short. Keep everything in them and just tidy it into the summary and, if it needs one, a short paragraph. Lead with the most interesting thing.`;
  return `My notes hold more than the post needs. Keep the post to about ${walkTarget(words)} words, not counting the title or captions: the summary and one or two short paragraphs. Pick the one to three most interesting things and drop everything else without mentioning it${photos ? ", except a detail a caption can carry" : ""}. Lead with the most interesting thing.

Interesting: something new or unusual, a first or a milestone, something people passing by would notice or wonder about, and my best jokes or opinions. Boring, so leave it out unless it's unusual: the routine steps of the gantry's cycle (segments hung, gluing, post-tensioning, hangers), which the site already tracks; where exactly I stood or walked; and things that look the same as last time.`;
}

/**
 * Write with AI's chat (WalkNotes.js): the rules for writing a whole update or blog post with Mike, as the conversation's
 * system message. He sends notes and photos, in no particular order and with no captions, and the model looks at the
 * photos, puts them in order and writes their captions. Every reply is the whole post in a tagged format, one item per
 * line (walkReply.js reads it), so each one can be shown as a preview and later fill in the editor.
 * @param {object} c
 * @param {"update" | "blog"} c.kind
 * @param {string} [c.standardTitle] An update's date title, for the model to keep or replace.
 * @param {string} c.notes Everything Mike has written in the chat so far, for the post's length.
 * @param {number} c.photoCount Every photo in the chat, the post's own (`post.photoCount`) included.
 * @param {{ title?: string, text: string, photoCount: number }} [c.post] The post as it already is, when it has text
 *   (walkChat.js's startPost): then it's edited, with only what Mike asks for changed, rather than written from the notes.
 * @returns {string}
 */
export function chatPrompt({ kind, standardTitle, notes, photoCount, post }) {
  const update = kind === "update";
  const added = photoCount - (post?.photoCount ?? 0);
  const title = post?.title
    ? `- A title. It has one: keep it word for word unless I ask for another.`
    : update
      ? `- A title. The standard title is "${standardTitle}". Keep it unless something from this walk stands out enough for a title of its own, like "The Clayton Clipper finishes hanging span 35; new girder arrives" or "The Surrey Sprinter hangs its first span past Green Timbers".`
      : `- A title, like "The curious case of Clayton Clipper span 50" or "I found someone who posts Clayton Clipper videos on TikTok".`;
  const summary = update
    ? `- A summary: the post's first paragraph, 150 characters at most, counting spaces (about 25 words). It shows on its own on the progress card on the site's home page, which has to fit all of it, then opens the post on Trackside. Lead with the most interesting thing and actually say it, like the opening of a story, not a teaser or a summary of the whole post.`
    : `- A summary: the post's first paragraph, a few sentences at most. It doesn't show on the progress card, so it can run longer than an update's. Lead with the most interesting thing and actually say it, like the opening of a story, not a teaser.`;
  const oldPhotos = post?.photoCount
    ? `
- The photos already in the post, Photo 1${post.photoCount > 1 ? ` to Photo ${post.photoCount}` : ""}. You may not be able to see them, so go by their captions. Keep each one where it is, with its caption word for word, unless I ask you to change it.`
    : "";
  const newPhotos = added
    ? `
- My ${post ? "new " : ""}photos. They come in no particular order, each after a "Photo n:" label: refer to them by those numbers. Put each one after the paragraph it goes with, in the order that tells the story best.
- A caption for each photo. I don't write captions: write them from what you see in the photo and what my notes say about it. ${CAPTION_JOB} One or two short sentences.
- Nothing said twice. Never restate in a caption anything the summary or paragraphs say, and never restate in them anything a caption says. Before you reply, check every caption against the body: if something is in both, keep it where it works best and cut it from the other.
- Captions are optional. If a photo has nothing to add to the story, leave its caption empty ("PHOTO 1:" with nothing after it) rather than padding it, repeating the body or making something up.`
    : "";
  const photos = oldPhotos + newPhotos;
  const format = [
    "NOTE: only if you need to tell me something or ask me a question",
    update && !post?.title ? "TITLE: keep (or TITLE: the new title)" : "TITLE: the title",
    "SUMMARY: the summary",
    "PARAGRAPH: a paragraph",
    ...(photoCount
      ? ["PHOTO 1: its caption, or nothing", "PARAGRAPH: another paragraph"]
      : ["PARAGRAPH: another paragraph"]),
  ].join("\n");
  const intro = post
    ? `We're editing ${update ? "a construction update" : "a blog post"} for ${ABOUT} together, in a chat. It's already written, and this is the whole post as it is now:

${post.text}

I'll tell you what to change, or send new notes${added ? " and photos" : ""} to work into it. You have the post, so never ask me to send it. Change only what I ask for, and what new notes need: leave everything else word for word, at the length it is, even where it doesn't follow the rules below, which are for what you write or change. If a message doesn't ask for a change or add anything, reply with the post exactly as it is, and ask me on the NOTE line what I'd like changed.`
    : `We're writing ${update ? "a construction update" : "a blog post"} for ${ABOUT} together, in a chat. I'll send my notes from a walk${photoCount ? " and my photos" : ""}, then ask for changes until it's right.

${lengthRule(notes, photoCount > 0)}`;
  return `${intro}

My messages mix what I saw with instructions to you, like "include a link to https://…" (usually an earlier post of mine) or "mention this in the summary". Follow the instructions, but never put them in the post.

${WALK_VOICE}${post ? "" : WALK_REWRITE}

${WALK_NO_INVENTION}${photoCount ? ` What you can clearly see in a photo is fine to use, but don't guess what something is, its name or a number: if my notes don't say, keep it general.` : ""}

The post has:

${title}
${summary}
- Paragraphs that carry on from the summary, never repeating what it says.${photos}

Style:

${STYLE_GUIDE}

Every reply is the whole post, in exactly this format, one item per line, in the order they go in the post, with no line breaks inside an item:

${format}

When I ask for a change, make it and reply with the whole post again, keeping everything I didn't ask you to change.${photoCount ? " Use every photo exactly once, unless I ask you to leave one out." : ""} Put anything you need to tell me or ask me, like something you couldn't make out in a photo, on one NOTE line first, and leave it out when there's nothing to say: never put it in the post.

In every item, ${MARKDOWN}

Reply with nothing before or after it.`;
}
