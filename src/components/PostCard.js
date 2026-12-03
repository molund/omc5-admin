// A post's card, as the Trackside page lists them: its heading (a blog post's title, or an update's date with its
// headline), its summary (the first few lines), what it is, its comments, hearts and views with the site's icons, and its star. A press anywhere the card's
// own controls don't take calls onPress. usePostStats fetches the counts the cards show.
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { pageHeading } from "../lib/time.js";
import { isDateTitle } from "../lib/titles.js";
import { commentCounts } from "../services/remark42.js";
import { cachedHearts, refreshHearts } from "../services/hearts.js";
import { Icon } from "./Icon";
import { Pill, useTapAway } from "./ui.js";

// the "New!" starburst's ink, the black of its edge (newBurst in iconShapes.js)
const NEW_INK = "#000000";

const looks = (tw) => ({
  row: tw`gap-2.5 border-b border-line bg-panel px-3 py-3`,
  // a row while it's pressed
  rowPressed: tw`opacity-70`,
  // a row changed here: a stripe in the accent colour down its left
  changed: [tw`border-l-4 pl-2`, { borderLeftColor: tw.color("accent") }],
  heading: tw`text-sm font-semibold leading-snug text-ink`,
  headline: tw`text-sm leading-snug text-ink`,
  // its summary, cut to a few lines so the list stays quick to scan
  summary: tw`text-sm leading-snug text-mute`,
  meta: tw`text-xs text-mute`,
  // a count beside its icon (comments, hearts, views), on its own line under a row's meta
  stat: tw`text-xs text-mute`,
  // the "New!" written on the starburst, in its 90s look: black, bold italic Arial (the colour is the burst's art)
  newText: { color: NEW_INK, fontFamily: "Arial", fontWeight: "700", fontStyle: "italic", fontSize: 10 },
  // what the starburst means, in a dark tip above it while it's tapped open
  tip: [tw`rounded-md bg-ink px-2.5 py-1.5`, { width: 220 }],
  tipText: tw`text-xs leading-snug text-panel`,
  star: tw`h-11 w-11 items-center justify-center rounded-lg border border-line bg-panel`,
  starPressed: tw`opacity-60`,
});

/**
 * What Trackside shows for it: a blog post's title; an update's date and time, with its headline unless it's the date title.
 * An update isn't called one: only a blog post is named as such (its meta), and each has its Add button's icon (Home).
 */
export function named(note) {
  const post = note.fields.post;
  const day = pageHeading(note.key).split(" at ")[0];
  const headline = !post && note.title && !isDateTitle(note.title) ? note.title : "";
  return {
    heading: post ? note.title : pageHeading(note.key),
    headline,
    meta: post ? `Blog post · ${day}` : "",
    icon: post ? "file" : "fileLines",
  };
}

const plural = (n, one) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

/**
 * The comment counts (once per visit: null until they come, and on failure) and the hearts and views (the kept ones at
 * once, fetched again at most about once an hour) of the given posts; and `refresh`, which fetches some posts' afresh.
 * @param {object[]} notes The posts whose counts are fetched, on the way in.
 * @param {Map<string, string>} slugs Their slugs by note key (slugsOf in lib/titles.js).
 */
export function usePostStats(notes, slugs) {
  const [counts, setCounts] = useState(null);
  const [countError, setCountError] = useState(null);
  useEffect(() => {
    let live = true;
    commentCounts(notes.map((n) => slugs.get(n.key)))
      .then((c) => live && setCounts(c))
      .catch((e) => live && setCountError(e.message));
    return () => {
      live = false;
    };
    // the list only matters on the way in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [hearts, setHearts] = useState(cachedHearts);
  useEffect(() => {
    let live = true;
    refreshHearts(notes.map((n) => slugs.get(n.key))).then((h) => live && h && setHearts(h));
    return () => {
      live = false;
    };
    // the list only matters on the way in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    countError,
    /** Its comment count, or null until the counts come. */
    countOf: (note) => (counts ? (counts.get(slugs.get(note.key)) ?? 0) : null),
    /** Its hearts and views, or nulls before the hearts service's counts have ever come. */
    heartsOf: (note) => ({ h: hearts.hearts[slugs.get(note.key)], v: hearts.views[slugs.get(note.key)] }),
    /** Fresher counts, by slug, over the ones there are. */
    addCounts: (fresh) => setCounts((c) => new Map([...(c ?? []), ...fresh])),
    /** Fetches their comments, hearts and views afresh, and keeps them; on failure, their counts stay as they were. */
    refresh: (posts) => {
      const these = posts.map((n) => slugs.get(n.key));
      return Promise.all([
        commentCounts(these, { fresh: true })
          .then((fresh) => {
            setCounts((c) => new Map([...(c ?? []), ...fresh]));
            setCountError(null);
          })
          .catch(() => {}),
        refreshHearts(these, { fresh: true }).then((h) => h && setHearts(h)),
      ]);
    },
  };
}

const NEW_MEANS = "One of the newest 10 posts, so Trackside shows it whether it's featured or not.";

/** A post in the newest 10: a yellow "New!" starburst, as on a 90s web page. A tap shows what it means, above it. */
function NewBurst() {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const [open, setOpen] = useState(false);
  // the tap on the starburst that closes its tip is a tap anywhere too, and mustn't open it again
  const closedAt = useRef(0);
  useTapAway(open, () => {
    closedAt.current = Date.now();
    setOpen(false);
  });
  return (
    <View style={[tw`relative`, open && { zIndex: 10 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="New"
        accessibilityHint={NEW_MEANS}
        onPress={() => Date.now() - closedAt.current > 100 && setOpen(true)}
      >
        <Icon name="newBurst" color={colors.ink} size={32} />
        <View style={tw`absolute inset-0 items-center justify-center`}>
          <Text style={s.newText}>New!</Text>
        </View>
      </Pressable>
      {open && (
        // a tap or click anywhere closes it (useTapAway)
        <View style={[tw`absolute bottom-9 left-0`, s.tip]}>
          <Text style={s.tipText}>{NEW_MEANS}</Text>
        </View>
      )}
    </View>
  );
}

/** One of a card's counts after its icon, as on Trackside: comments, hearts or views. */
function Stat({ icon, value, label }) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  return (
    <View accessible accessibilityLabel={label} style={tw`flex-row items-center gap-1`}>
      <Icon name={icon} color={colors.mute} size={14} />
      <Text style={s.stat}>{value}</Text>
    </View>
  );
}

/**
 * A post's comments, hearts and views in Trackside's order, with its icons, on a line of their own: on its card and in its
 * preview. The hearts and views only once the hearts service's counts have come.
 * @param {{ comments: number|null, hearts: { h?: number, v?: number } }} props
 */
export function Stats({ comments, hearts }) {
  const { tw } = useTw();
  return (
    <View style={tw`flex-row flex-wrap items-center gap-3`}>
      <Stat
        icon="comment"
        value={comments ?? "–"}
        label={comments == null ? "Comments not loaded" : plural(comments, "comment")}
      />
      {hearts.h != null && (
        <>
          <Stat icon="heart" value={hearts.h} label={plural(hearts.h, "heart")} />
          <Stat icon="eye" value={hearts.v ?? 0} label={plural(hearts.v ?? 0, "view")} />
        </>
      )}
    </View>
  );
}

/** The star, for one post: outlined when it isn't featured on Trackside, filled in gold when it is; a press flips it. */
export function Star({ value, onChange, heading }) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={`Feature ${heading} on Trackside`}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [s.star, pressed && s.starPressed]}
    >
      <Icon name={value ? "starFilled" : "star"} color={value ? colors.date : colors.mute} size={20} />
    </Pressable>
  );
}

/**
 * @param {object} props
 * @param {object} props.note The update or blog post.
 * @param {number|null} props.comments Its comment count, or null before it's known.
 * @param {{ h?: number, v?: number }} props.hearts Its hearts and views (usePostStats' heartsOf).
 * @param {boolean} props.featured Its star, as it is now.
 * @param {(on: boolean) => void} props.onFeatured
 * @param {"on"|"off"|"readonly"} props.setting Its comments, as they are now with this device's changes: a pill when
 *   they're off or read-only.
 * @param {boolean} [props.newest] In the newest 10, which /trackside/ shows starred or not: a pill.
 * @param {boolean} [props.changed] Changed here: the accent stripe.
 * @param {boolean} [props.waiting] Made by a change that hasn't been pushed yet, so it isn't on the site.
 * @param {() => void} props.onPress
 * @param {React.ReactNode} [props.children] What goes under the card's top row.
 */
export function PostCard({
  note,
  comments,
  hearts,
  featured,
  onFeatured,
  setting,
  newest,
  changed,
  waiting,
  onPress,
  children,
}) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const { heading, headline, meta, icon } = named(note);
  const blog = !!note.fields.post;
  const line = [meta, waiting && "waiting to push"].filter(Boolean).join(" · ");
  // its type's icon, by its heading (an update's date, a blog post's title), and on a blog post's date line
  const mark = <Icon name={icon} color={colors.mute} size={14} />;
  return (
    // a press anywhere its own controls don't take calls onPress; not one accessible element, so VoiceOver still reaches
    // those controls, with the text as the card's button
    <Pressable
      accessible={false}
      onPress={onPress}
      style={({ pressed }) => [s.row, changed && s.changed, pressed && s.rowPressed]}
    >
      <View style={tw`flex-row items-start gap-3`}>
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={`Preview ${heading}`}
          onAccessibilityTap={onPress}
          style={tw`flex-1 gap-0.5`}
        >
          <View style={tw`flex-row items-center gap-1.5`}>
            {mark}
            <Text style={[tw`flex-1`, s.heading]}>{heading}</Text>
          </View>
          {!!headline && <Text style={s.headline}>{headline}</Text>}
          {!!note.fields.summary && (
            <Text numberOfLines={3} style={s.summary}>
              {note.fields.summary}
            </Text>
          )}
          {!!line && (
            <View style={tw`flex-row items-center gap-1.5`}>
              {blog && mark}
              <Text style={s.meta}>{line[0].toUpperCase() + line.slice(1)}</Text>
            </View>
          )}
          <Stats comments={comments} hearts={hearts} />
          {/* only what isn't the usual: comments on, and older than the newest 10, have no pill */}
          {(setting !== "on" || newest) && (
            <View style={tw`flex-row flex-wrap items-center gap-1.5`}>
              {setting === "off" && <Pill tone="problem">Comments off</Pill>}
              {setting === "readonly" && <Pill tone="warn">Read-only</Pill>}
              {newest && <NewBurst />}
            </View>
          )}
        </View>
        <Star value={featured} onChange={onFeatured} heading={heading} />
      </View>
      {children}
    </Pressable>
  );
}
