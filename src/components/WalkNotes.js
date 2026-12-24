// Write with AI: the second way to write an update or blog post, as a chat. Mike sends notes and photos, in no particular
// order and with no captions, and the model chosen in Settings (one that can see photos) looks at them and writes the whole
// post: it orders the photos and writes their captions (writingPrompt.js's chatPrompt). Each reply shows as a preview of
// the post, and he can keep asking for changes. Only "Use this post" fills in the normal editor (walkReply.js reads the
// reply), and he can come back to the chat and use a later reply instead. The chat and its photos stay in the draft until
// the post is saved. A post that already has text is given to the model as it is when the chat starts, photos and all, to
// edit rather than write. It needs the iPhone's OpenRouter key, so the Claude app can't run it.
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Linking, Pressable, Text, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import { chatPrompt } from "../lib/writingPrompt.js";
import { parseWalkReply } from "../lib/walkReply.js";
import { inline } from "../lib/inline.js";
import {
  allPhotos,
  chatOf,
  conversation,
  emptyWalk,
  postBlocks,
  sentPhotos,
  startPhotos,
  startPost,
  transcript,
  unusedPhotos,
  withStartTitle,
} from "../lib/walkChat.js";

export { allPhotos, emptyWalk, unusedPhotos };
import { logPrompt, notePrompt } from "../lib/promptLog.js";
import { pickPhoto, preparePhoto } from "../platform/photos";
import { PROMPT_VERSION } from "../platform/promptVersion";
import { canKeepToken, readAIKey } from "../platform/secrets";
import { askModel, priceText, SEEING_MODELS, seeingModelOf } from "../services/openrouter.js";
import { cachedPrices, refreshPrices } from "../services/modelPrices.js";
import { filesIn, SitePhoto } from "./BlockEditor.js";
import { Body, Button, Confirm, Field, Notice, Panel, Segmented, SplitButton } from "./ui.js";

const looks = (tw) => ({
  // Mike's messages: on the code grey, set in from the left like a chat app's own side
  mine: tw`ml-8 gap-2 rounded-lg bg-code p-3`,
  // the AI's note to Mike, over its preview
  aiNote: tw`text-sm leading-snug text-ink`,
  // a photo's number, over its thumbnail
  thumbLabel: tw`text-xs font-semibold text-mute`,
  thumb: tw`h-16 w-16 rounded-md bg-code`,
  thumbRemove: tw`absolute right-0 top-0 h-6 w-6 items-center justify-center rounded-full bg-ink`,
  thumbRemoveText: tw`text-xs font-bold text-panel`,
  // the preview: as the post reads, heading first
  previewTitle: tw`text-base font-semibold leading-snug text-ink`,
  previewText: tw`text-sm leading-normal text-ink`,
  previewCaption: tw`text-xs italic leading-snug text-mute`,
  previewPhoto: tw`w-full rounded-md bg-code`,
  bold: tw`font-semibold`,
  link: tw`text-accent underline`,
  cost: tw`text-xs text-mute`,
});

/** Write with AI | Write it myself, over the editor. */
export function WalkSwitch({ value, onChange }) {
  return (
    <Segmented
      options={[
        { value: "walk", label: "Write with AI" },
        { value: "write", label: "Write it myself" },
      ]}
      value={value}
      onChange={onChange}
    />
  );
}

/** After filling in: a reminder to check it, and what the reply got wrong. */
export function FilledNotice({ problems }) {
  return (
    <>
      <Notice>Filled in by AI. Check it over before you review it. Write with AI still has the chat.</Notice>
      {problems.map((p) => (
        <Notice key={p}>{p}</Notice>
      ))}
    </>
  );
}

/** Text with the site's little markdown shown as it reads: bold, and links that open. */
function Rich({ text, style }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  return (
    <Text style={style}>
      {inline(text).map((r, i) => (
        <Text
          key={i}
          style={[r.bold && s.bold, r.href && s.link]}
          onPress={r.href ? () => Linking.openURL(r.href) : undefined}
        >
          {r.text}
        </Text>
      ))}
    </Text>
  );
}

/** A photo in the chat, by its photoId: its number over it, and ✕ to take it out while it's still unsent. */
function Thumb({ id, n, onRemove }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const p = useDesk().photos[id];
  return (
    <View style={tw`gap-0.5`}>
      <Text style={s.thumbLabel}>{n ? `Photo ${n}` : "New"}</Text>
      <View>
        {p ? (
          <Image accessibilityLabel={n ? `Photo ${n}` : "A new photo"} source={{ uri: p.dataUrl }} style={s.thumb} />
        ) : (
          <View style={s.thumb} />
        )}
        {onRemove && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take this photo out"
            onPress={onRemove}
            style={s.thumbRemove}
          >
            <Text style={s.thumbRemoveText}>✕</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/**
 * A reply as the post it would make: the title, summary, paragraphs and photos with their captions. `had`: the photos of
 * the post the chat started from, as its blocks.
 */
function Preview({ post, photoOf, had, standardTitle }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const photos = useDesk().photos;
  const title = post.keepTitle || !post.title ? standardTitle : post.title;
  return (
    <Panel>
      {title ? <Text style={s.previewTitle}>{title}</Text> : null}
      {post.blocks.map((b, i) => {
        if (b.type !== "photo") return <Rich key={i} text={b.text} style={s.previewText} />;
        const p = photos[photoOf(b.n)];
        return (
          <View key={i} style={tw`gap-1`}>
            {p ? (
              <Image
                accessibilityLabel={b.caption || `Photo ${b.n}`}
                source={{ uri: p.dataUrl }}
                style={[s.previewPhoto, { aspectRatio: p.width / p.height }]}
                resizeMode="cover"
              />
            ) : had[b.n - 1]?.file && !had[b.n - 1].photoId ? (
              <SitePhoto file={had[b.n - 1].file} caption={b.caption} />
            ) : (
              <Body small mute>{`Photo ${b.n} isn't on this device any more.`}</Body>
            )}
            {b.caption ? <Rich text={b.caption} style={s.previewCaption} /> : null}
          </View>
        );
      })}
    </Panel>
  );
}

/**
 * @param {object} props
 * @param {"update" | "blog"} props.kind
 * @param {object} props.value The chat: its `messages` ({ role: "user", text, photoIds } or { role: "assistant", text,
 *   model, cost }), the `draft` being written ({ text, photoIds }), and the post it started from (`start`), if any.
 * @param {(walk: object) => void} props.onChange
 * @param {string} props.day "2026-11-12", for photo names
 * @param {string} [props.standardTitle] An update's date title, for the AI to keep or replace.
 * @param {{ title: string, blocks: object[] }} [props.post] The post as it is in the editor, when it already has something
 *   in it: a new chat starts from it, and filling in replaces it.
 * @param {(post: { title?: string, keepTitle: boolean, blocks: object[], problems: string[] }) => void} props.onFill
 */
export function WalkNotes({ kind, value, onChange, day, standardTitle, post: current, onFill }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  const chat = chatOf(value);
  const { messages, draft } = chat;
  // the post the chat is about: set by its first message, and the same from then on, as the replies carry it on
  const start = messages.length ? chat.start : current;
  const [problems, setProblems] = useState([]); // why a message couldn't be sent, or a reply used
  const [writing, setWriting] = useState(null); // the model being asked
  const [adding, setAdding] = useState(false); // photos being resized
  const [confirming, setConfirming] = useState(null); // the reply to use, once replacing the post's text is confirmed
  const [clearing, setClearing] = useState(false); // Start over was pressed, and wants its confirmation
  const stop = useRef(null); // the AbortController of the request running, for Stop
  // leaving the screen stops a request still running
  useEffect(() => () => stop.current?.abort(), []);
  const model = seeingModelOf(desk.aiModel);
  const [prices, setPrices] = useState(cachedPrices);
  useEffect(() => {
    if (canKeepToken) refreshPrices().then((p) => p && setPrices(p));
  }, []);

  const set = (patch) => onChange({ ...chat, ...patch });
  const setDraft = (patch) => set({ draft: { ...draft, ...patch } });
  // the chat's photos, numbered from the post's own, then in the order they were sent: Photo 1 is sent[0]
  const sent = sentPhotos(messages, start);
  const numberOf = (id) => sent.indexOf(id) + 1;
  const photoOf = (n) => sent[n - 1];
  const userText = messages.filter((m) => m.role === "user").map((m) => m.text);
  const lastReply = messages.map((m) => m.role).lastIndexOf("assistant");
  const canSend = (draft.text.trim() || draft.photoIds.length) && !writing && !adding && desk.aiKeyInfo;

  async function addPhotos() {
    setProblems([]);
    const files = await pickPhoto(true);
    if (!files.length) return;
    setAdding(true);
    const ids = [];
    try {
      for (const f of files) ids.push(desk.addPhoto(await preparePhoto(f)));
    } catch (e) {
      setProblems([e.message]);
    } finally {
      setAdding(false);
      if (ids.length) setDraft({ photoIds: [...draft.photoIds, ...ids] });
    }
  }

  function removePhoto(id) {
    desk.dropPhotos([id]);
    setDraft({ photoIds: draft.photoIds.filter((p) => p !== id) });
  }

  /** Sends the draft, with the whole chat before it, and adds the reply. */
  async function send(m) {
    setProblems([]);
    const mine = { role: "user", text: draft.text.trim(), photoIds: draft.photoIds };
    const before = messages;
    const asked = [...before, mine];
    onChange({ start, messages: asked, draft: { text: "", photoIds: [] } });
    setWriting(m);
    const controller = new AbortController();
    stop.current = controller;
    const system = chatPrompt({
      kind,
      standardTitle,
      notes: [...userText, mine.text].join("\n\n"),
      photoCount: sentPhotos(asked, start).length,
      post: startPost(start),
    });
    // kept as test data (lib/promptLog.js): the rules and the chat as text, with the photos only as their numbers
    const kept = logPrompt({
      prompt: transcript(system, asked, start),
      version: PROMPT_VERSION,
      field: "Write with AI",
      writes: kind === "update" ? "an update" : "a blog post",
      text: mine.text,
      context: { standardTitle, photos: sentPhotos(asked, start).length, messages: asked.length },
      model: m.id,
    });
    try {
      const key = await readAIKey();
      if (!key) throw new Error("There's no OpenRouter key on this iPhone. Add one in Settings.");
      const { text, cost } = await askModel({
        key,
        model: m.id,
        messages: conversation(system, asked, desk.photos, start),
        signal: controller.signal,
      });
      notePrompt(kept, { reply: text, cost });
      onChange({
        start,
        messages: [...asked, { role: "assistant", text, model: m.id, cost }],
        draft: { text: "", photoIds: [] },
      });
    } catch (e) {
      notePrompt(kept, { error: e.message, cost: e.cost });
      // the message goes back in the box, to send again
      onChange({ start: chat.start, messages: before, draft: { text: mine.text, photoIds: mine.photoIds } });
      if (!controller.signal.aborted) setProblems([e.message]);
    } finally {
      stop.current = null;
      setWriting(null);
    }
  }

  /** Fills in the editor with a reply's post. */
  function use(post) {
    setConfirming(null);
    setProblems([]);
    onFill({
      ...post,
      blocks: postBlocks(post, sent, { day, taken: filesIn(desk.parsed), stamp: Date.now().toString(36) }, start),
    });
  }

  const boxName = messages.length ? "Your reply" : start ? "Your changes" : "Your notes";

  if (!canKeepToken)
    return (
      <Notice>
        Write with AI runs in the Leash Log on the iPhone, which has the OpenRouter key. Here, use Write it myself.
      </Notice>
    );

  return (
    <View style={tw`gap-3`}>
      {messages.length > 0 && (
        <View style={tw`flex-row justify-end`}>
          <Button kind="link" small title="Start over" disabled={!!writing} onPress={() => setClearing(true)} />
        </View>
      )}
      {clearing && (
        <Confirm
          action="Start over"
          onCancel={() => setClearing(false)}
          onConfirm={() => {
            setClearing(false);
            setProblems([]);
            onChange(emptyWalk());
          }}
        >
          Start the chat over? Its messages and photos go. Anything already filled in stays.
        </Confirm>
      )}
      {messages.map((m, i) => {
        if (m.role === "user")
          return (
            <View key={i} style={s.mine}>
              {m.text ? <Body>{m.text}</Body> : null}
              {m.photoIds?.length > 0 && (
                <View style={tw`flex-row flex-wrap gap-2`}>
                  {m.photoIds.map((id) => (
                    <Thumb key={id} id={id} n={numberOf(id)} />
                  ))}
                </View>
              )}
            </View>
          );
        const photoCount = sentPhotos(messages.slice(0, i), start).length;
        const post = withStartTitle(parseWalkReply(m.text, photoCount, { leaveOut: true }), start, standardTitle);
        const usable = !!post.blocks[0].text;
        return (
          <View key={i} style={tw`gap-2`}>
            {post.note ? <Rich text={post.note} style={s.aiNote} /> : null}
            {usable ? (
              <Preview post={post} photoOf={photoOf} had={startPhotos(start)} standardTitle={standardTitle} />
            ) : (
              <Panel>
                <Body>{m.text}</Body>
              </Panel>
            )}
            {post.problems.map((p) => (
              <Notice key={p}>{p}</Notice>
            ))}
            {m.cost != null && (
              <Text
                style={s.cost}
              >{`${SEEING_MODELS.find((x) => x.id === m.model)?.label ?? m.model} · ${(m.cost * 100).toPrecision(2)}¢`}</Text>
            )}
            {usable && i === lastReply && (
              <Button
                kind="green"
                title="Use this post"
                disabled={!!writing}
                onPress={() => (current ? setConfirming(post) : use(post))}
              />
            )}
          </View>
        );
      })}
      {confirming && (
        <Confirm action="Use it" onCancel={() => setConfirming(null)} onConfirm={() => use(confirming)}>
          {`Replace the ${kind === "update" ? "update's" : "post's"} title, summary, paragraphs and photos with this one?`}
        </Confirm>
      )}
      {!desk.aiKeyInfo && <Notice>Writing with AI needs an OpenRouter key. Add one in Settings.</Notice>}
      {problems.map((p) => (
        <Notice key={p} tone="problem">
          {p}
        </Notice>
      ))}
      <Field
        multiline
        heading={boxName}
        value={draft.text}
        onChangeText={(text) => setDraft({ text })}
        placeholder={
          messages.length
            ? "What to change: shorter, a different title, leave out photo 2…"
            : start
              ? "What to change in this post, or new notes and photos to work into it. The AI has the post as it is now."
              : "Everything you saw on the walk, and anything the AI should do. Add your photos in any order."
        }
        noAi
        label={boxName}
        style={messages.length ? undefined : tw`min-h-32`}
      />
      {draft.photoIds.length > 0 && (
        <View style={tw`flex-row flex-wrap gap-2`}>
          {draft.photoIds.map((id) => (
            <Thumb key={id} id={id} onRemove={writing ? undefined : () => removePhoto(id)} />
          ))}
        </View>
      )}
      <Button
        kind="dashed"
        title={adding ? "Resizing…" : "+ Photos"}
        disabled={adding || !!writing}
        onPress={addPhotos}
      />
      <SplitButton
        title={writing ? `Writing with ${writing.label}…` : `Send to ${model.label}`}
        disabled={!canSend}
        busy={!!writing}
        onStop={() => stop.current?.abort()}
        onPress={() => send(model)}
        options={SEEING_MODELS.map((x) => ({ value: x.id, label: x.label, detail: priceText(x, prices) }))}
        value={model.id}
        onPick={(id) => canSend && send(seeingModelOf(id))}
        menuLabel="Send to another model"
      />
    </View>
  );
}
