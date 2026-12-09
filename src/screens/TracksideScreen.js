// Posts: every update and blog post, as cards, to read, edit, feature on Trackside or change the comments of. The tabs:
// Highlights (what /trackside/ shows: the newest 10 and the older featured ones), every update, or every blog post, newest
// first. Each card shows its comments, hearts and views, its comments setting (On, Off or Read-only) and its star: whether
// it's featured on Trackside (/trackside/'s scroll shows it once it's older than the newest 10, which are always shown; an
// update only with `featured: true`, a blog post unless it has `featured: false`). A press anywhere else on a card opens a
// preview that steps through the list: the post's own page on the site (PostFrame, its ?embed form), with its comment box
// and all its controls, or the post drawn here while it's waiting to push. Its Edit opens the post's editor, which lists
// its addendums, each with its own Edit, and its settings change the star and comments. Those are sent all
// together as one change (`comments` in lib/changes.js). The filters show the posts by their saved comments setting, or
// just the ones changed here, and Featured only (not on the Highlights tab) narrows any of them to the saved featured
// ones. Off can't be picked for a post with comments: they'd vanish from Trackside while still on the server, so they're
// deleted there first.
import { useMemo, useState } from "react";
import { ActivityIndicator, Image, Linking, Modal, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk, useDraft } from "../state/desk.js";
import { inAddendumWindow, listEntries, waitingAt } from "../lib/entries.js";
import { clock, nowKey, parseKey } from "../lib/time.js";
import { slugsOf } from "../lib/titles.js";
import { inline } from "../lib/inline.js";
import { commentCounts, photoUrl, threadUrl } from "../services/remark42.js";
import { Body, Button, Checkbox, Link, Notice, Row, Segmented } from "../components/ui.js";
import { Icon } from "../components/Icon";
import { PostCard, Star, Stats, named, usePostStats } from "../components/PostCard.js";
import { PostFrame } from "../components/PostFrame";
import { load, save } from "../platform/storage";
import { SafeArea } from "../components/SafeArea";

const LABEL = { on: "On", off: "Off", readonly: "Read-only" };
// a row's comments setting, on its card
// /trackside/ always shows this many of the newest updates and blog posts, featured or not (PAGE_SIZE in molund/omc5's
// trackside/TracksidePage.svelte)
const NEWEST = 10;
const FILTERS = ["on", "off", "readonly"];

const looks = (tw) => ({
  meta: tw`text-xs text-mute`,
  changedNote: tw`text-xs font-semibold text-accent`,
  list: tw`overflow-hidden rounded-lg border border-line`,
  bar: tw`gap-2.5 rounded-lg border border-line bg-panel p-3`,
  barCount: tw`text-sm font-semibold text-ink`,
  // the filters, inset as far as a row's text is (the list's 1-point border, then the row's px-3), so they line up
  // exactly with every row's
  filterInset: [tw`px-3`, { marginHorizontal: 1 }],
  // the filters as one control: On, Off and Read-only over All and Changed, one of the five picked; All and Changed are
  // views rather than settings, so their row is lighter, in the link colour
  grid: tw`overflow-hidden rounded-md border border-button-line bg-button-bg`,
  gridBottom: tw`border-t border-button-line bg-panel`,
  cell: tw`min-h-7 items-center justify-center px-1`,
  cellLine: tw`border-l border-button-line`,
  cellOn: tw`bg-accent`,
  cellText: tw`text-xs font-semibold text-button-ink`,
  cellTextOn: tw`text-xs font-semibold text-accent-ink`,
  cellTextView: tw`text-xs font-semibold text-link`,
  // Highlights | Updates | Blog posts: tabs, underlined in the accent colour when picked, so they don't look like the filters under them
  tabs: tw`border-b border-line`,
  tab: tw`min-h-10 justify-center border-b-4 border-transparent px-0.5`,
  tabOn: [tw`border-b-4`, { borderBottomColor: tw.color("accent") }],
  tabText: tw`text-base font-semibold text-mute`,
  tabTextOn: tw`text-base font-bold text-ink`,
  // the count after a tab's name, a step smaller, so the three tabs fit across a phone at large text sizes
  tabCount: tw`text-sm font-semibold text-mute`,
  // the reload arrow that refreshes every post's counts, as in a browser's address bar; a spinner takes its place
  reload: tw`h-8 w-8 items-center justify-center rounded-md`,
  reloadPressed: tw`opacity-60`,
  // the preview: a card over the list dimmed
  // the dimming is the dark theme's background colour (theme/tw.js) at 90%
  backdrop: [tw`px-4 pt-4 pb-5`, { backgroundColor: "rgba(20, 24, 28, 0.9)" }],
  // the whole height of the window: the arrows at the top and the setting at the bottom stay put, the post scrolls between
  card: [tw`overflow-hidden rounded-xl bg-panel`, { width: "100%", maxWidth: 560, flex: 1 }],
  dim: tw`opacity-40`,
  cardTop: tw`border-b border-line px-3 py-2.5`,
  // Back, as the other pages have it beside the sync bar (App.js): a rounded square with a chevron
  back: tw`h-11 w-11 items-center justify-center rounded-md border border-button-line bg-button-bg`,
  backPressed: tw`opacity-80`,
  step: tw`h-11 w-11 items-center justify-center rounded-full border border-button-line bg-button-bg`,
  // the top row is in fixed sizes, about 105% of text-xs and text-sm, so it fits across a phone at any text size: Edit
  // and + Addendum, and where the preview is in the list
  topButton: tw`text-[12.5px] leading-[17px]`,
  position: tw`text-[14.5px] leading-[21px] font-semibold text-mute`,
  cardBody: tw`gap-2.5 px-4 pt-4 pb-2`,
  cardHeading: tw`text-lg font-bold leading-snug text-ink`,
  cardHeadline: tw`text-sm leading-snug text-mute`,
  photo: tw`h-56 w-full rounded-lg bg-code`,
  summary: tw`text-sm leading-relaxed text-ink`,
  addendums: tw`gap-2.5 border-t border-dashed border-line pt-2.5`,
  addendumsLabel: tw`text-xs font-semibold text-mute`,
  thumb: tw`h-14 w-20 rounded-md bg-code`,
  addendumTime: tw`text-xs font-semibold text-accent`,
  addendumText: tw`text-sm leading-snug text-ink`,
  // the little markdown a post's text can have (lib/inline.js): bold, and links in the link colour
  bold: tw`font-bold`,
  link: tw`text-link`,
  cardFoot: tw`gap-2.5 border-t border-line px-4 py-3`,
  // the bottom panel minimized: one line
  cardFootMin: tw`border-t border-line px-4 py-2`,
});

// the storage key for whether the preview's bottom panel is open
const FOOT_OPEN = "previewFootOpen";

const countLabel = (n) => (n == null ? "Comments not loaded" : n === 1 ? "1 comment" : `${n} comments`);

// the site's own address, which a link to one of its pages (/… or ?…) is read against
const SITE = new URL("/", threadUrl("")).href;

/** A link's props: on the web an <a> to a new tab, as ui.js's Link; the phone opens it in the default browser. */
const linkProps = (href) => {
  const to = new URL(href, SITE).href;
  return Platform.OS === "web"
    ? { accessibilityRole: "link", href: to, hrefAttrs: { target: "_blank", rel: "noopener" } }
    : { accessibilityRole: "link", onPress: () => Linking.openURL(to) };
};

/** A post's text with its bold and links as the site shows them; a link opens in the browser, not in the app. */
function Marked({ text, style }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  return (
    <Text style={style}>
      {inline(text).map((p, i) => (
        <Text key={i} style={[p.bold && s.bold, p.href && s.link]} {...(p.href ? linkProps(p.href) : {})}>
          {p.text}
        </Text>
      ))}
    </Text>
  );
}

/** The note's photo and its blocks' photos, in order. */
const photosOf = (fields) => [fields.photo?.file, ...fields.block.map((b) => b.photo?.file)].filter(Boolean);

/** On · Off · Read-only for one post; Off is greyed out while it has comments, or before its count is known. */
function Setting({ value, onChange, count }) {
  const options = ["on", "off", "readonly"].map((v) => ({
    value: v,
    label: LABEL[v],
    disabled: v === "off" && value !== "off" && count !== 0,
  }));
  return <Segmented options={options} value={value} onChange={onChange} />;
}

/**
 * The post as Trackside shows it, stepping through the list, with its settings under it, Edit to open its editor, and
 * + Addendum (`onAddendum`, only while an addendum can still go under it) to start one.
 */
function Preview({
  note,
  place,
  onStep,
  value,
  onChange,
  count,
  hearts,
  url,
  featured,
  onFeatured,
  onEdit,
  onAddendum,
  onRefresh,
  onClose,
}) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const { heading, headline, meta } = named(note);
  const photo = photosOf(note.fields)[0];
  // when Refresh was last pressed: the page loads again (PostFrame never uses a cached copy of its HTML)
  const [fresh, setFresh] = useState(0);
  // Refresh was pressed and the page hasn't finished loading again yet: a spinner in its place
  const [refreshing, setRefreshing] = useState(false);
  // the bottom panel open, or minimized to one line (never hidden): kept on this device, for every post's preview
  const [footOpen, setFootOpen] = useState(() => load(FOOT_OPEN, true));
  const showFoot = (open) => {
    setFootOpen(open);
    save(FOOT_OPEN, open);
  };
  // Refresh: a browser's reload arrow, a spinner in its place until the page has loaded again
  const refresh = refreshing ? (
    <View style={s.step}>
      <ActivityIndicator size="small" color={colors.accent} accessibilityLabel="Refreshing" />
    </View>
  ) : (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Refresh"
      onPress={() => {
        setRefreshing(true);
        setFresh(Date.now());
        // and its comments, hearts and views, here and on its card
        onRefresh();
      }}
      style={s.step}
    >
      <Icon name="reload" color={colors["button-ink"]} size={20} />
    </Pressable>
  );
  // opens or minimizes the bottom panel
  const footToggle = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={footOpen ? "Minimize the settings" : "Show the settings"}
      onPress={() => showFoot(!footOpen)}
      style={s.step}
    >
      <Icon name={footOpen ? "chevronDown" : "chevronUp"} color={colors["button-ink"]} size={20} />
    </Pressable>
  );
  const step = (by, label, icon, off) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={() => onStep(by)}
      style={[s.step, off && s.dim]}
    >
      <Icon name={icon} color={colors["button-ink"]} size={20} />
    </Pressable>
  );
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <SafeArea style={[tw`flex-1 items-center`, s.backdrop]}>
        <View style={s.card}>
          <View style={[tw`flex-row items-center justify-between`, s.cardTop]}>
            <View style={tw`flex-row items-center gap-2`}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={onClose}
                style={({ pressed, hovered }) => [s.back, (pressed || hovered) && s.backPressed]}
              >
                <Icon name="chevronLeft" color={colors.ink} size={20} />
              </Pressable>
              <Button small title="Edit ›" onPress={onEdit} textStyle={s.topButton} />
              {onAddendum && <Button small title="+ Addendum" onPress={onAddendum} textStyle={s.topButton} />}
            </View>
            <View style={tw`flex-row items-center gap-2`}>
              {step(-1, "Previous", "chevronLeft", place.at <= 0)}
              {place.at >= 0 && (
                <Text allowFontScaling={false} style={s.position}>{`${place.at + 1} of ${place.of}`}</Text>
              )}
              {step(1, "Next", "chevronRight", place.at >= place.of - 1)}
            </View>
          </View>
          {/* the post's own page on the site, with its comment box and all its controls, between the banners; drawn here
              instead while it's waiting to push, as it has no page yet */}
          {url ? (
            <PostFrame url={url} fresh={fresh} onLoad={() => setRefreshing(false)} style={tw`flex-1`} />
          ) : (
            <ScrollView style={tw`flex-1`} contentContainerStyle={s.cardBody}>
              {!!meta && <Text style={s.meta}>{meta}</Text>}
              <Text style={s.cardHeading}>{heading}</Text>
              {!!headline && <Text style={s.cardHeadline}>{headline}</Text>}
              <Stats comments={count} hearts={hearts} />
              {photo && <Image source={{ uri: photoUrl(photo) }} resizeMode="cover" style={s.photo} />}
              <Marked text={note.fields.summary} style={s.summary} />
              {/* the paragraphs and photos under it, in order; the photo already shown at the top isn't shown twice */}
              {note.fields.block.map((b, i) =>
                b.photo?.file
                  ? b.photo.file !== photo && (
                      <Image key={i} source={{ uri: photoUrl(b.photo.file) }} resizeMode="cover" style={s.photo} />
                    )
                  : !!b.text && <Marked key={i} text={b.text} style={s.summary} />,
              )}
              {note.followUps.length > 0 && (
                <View style={s.addendums}>
                  <Text style={s.addendumsLabel}>
                    {note.followUps.length === 1 ? "1 addendum" : `${note.followUps.length} addendums`}
                  </Text>
                  {note.followUps.map((f) => {
                    const thumb = photosOf(f.fields)[0];
                    return (
                      <View key={f.key} style={tw`flex-row items-start gap-2.5`}>
                        {thumb && <Image source={{ uri: photoUrl(thumb) }} resizeMode="cover" style={s.thumb} />}
                        <View style={tw`flex-1 gap-0.5`}>
                          <Text style={s.addendumTime}>{clock(f.key)}</Text>
                          <Marked text={f.fields.summary} style={s.addendumText} />
                          {f.fields.block
                            .filter((b) => b.text)
                            .map((b, i) => (
                              <Marked key={i} text={b.text} style={s.addendumText} />
                            ))}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          )}
          {!footOpen ? (
            // minimized: the page on the site, its star, Refresh, and the way to open it again (its comments setting only
            // when it's open)
            <View style={[tw`flex-row items-center gap-3`, s.cardFootMin]}>
              <View style={tw`flex-1`}>{!!url && <Link href={url} title="Open on the site ›" />}</View>
              <Star value={featured} onChange={onFeatured} heading={heading} />
              {!!url && refresh}
              {footToggle}
            </View>
          ) : (
            <View style={s.cardFoot}>
              {/* in the browser too, where every sign-in works; or the page here again, as it is on the site now */}
              <Row>
                {url ? <Link href={url} title="Open on the site ›" /> : <View />}
                <View style={tw`flex-row items-center gap-3`}>
                  {!!url && refresh}
                  {footToggle}
                </View>
              </Row>
              <Body small>{`Comments · ${countLabel(count)}`}</Body>
              {count > 0 && value !== "off" && (
                <Body small mute>
                  Off is available once its comments are deleted on Remark42.
                </Body>
              )}
              <Setting value={value} onChange={onChange} count={count} />
              <View style={tw`flex-row items-center gap-2.5`}>
                <Star value={featured} onChange={onFeatured} heading={heading} />
                <Body small>{featured ? "Featured on Trackside" : "Not featured on Trackside"}</Body>
              </View>
            </View>
          )}
        </View>
      </SafeArea>
    </Modal>
  );
}

/**
 * @param {object} props
 * @param {(change: object, opts: object) => void} props.onReview
 * @param {(target: object) => void} props.onOpen Opens an entry to edit: { type, key, noteKey? } (openEntry in App.js).
 * @param {number} [props.limit] Only the newest this many posts, without the tabs, filters and send bar: Home's panel.
 * @param {(reload: object) => object} [props.header] With `limit`, what goes over the posts (Home's panel's header), handed
 *   the reload arrow that refreshes every post's counts, to put in it.
 */
export function TracksideScreen({ onReview, onOpen, onAddendum, limit, header }) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  // the settings changed here, by note key; kept on this device like any form's draft
  const [d, update, reset] = useDraft("comments", () => ({ changes: {}, stars: {} }));
  const changes = d.changes ?? {};
  const stars = d.stars ?? {};
  const [kind, setKind] = useState("highlights");
  // the filter each tab starts on: All on Highlights, On on the others
  const defaultFilter = (k) => (k === "highlights" ? "all" : "on");
  const [filter, setFilter] = useState(() => defaultFilter(kind));
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [previewKey, setPreviewKey] = useState(null);
  // Refresh counts was pressed and every post's counts haven't all come back yet: a spinner in its place
  const [refreshingAll, setRefreshingAll] = useState(false);

  const all = useMemo(
    () => listEntries(desk.parsed, desk.deskEntries).filter((e) => e.type === "update" || e.type === "blog"),
    [desk.parsed, desk.deskEntries],
  );
  const savedStar = (note) => note.fields.featured === true;
  // the newest 10 updates and blog posts together, newest first, as /trackside/ counts them
  const newest = new Set(
    all
      .map((e) => e.note.key)
      .sort((a, b) => parseKey(b) - parseKey(a))
      .slice(0, NEWEST),
  );
  // Highlights: what /trackside/ shows, in its order: the newest 10, then the older featured ones (as saved, so one unstarred
  // here stays in the list until it's sent)
  const ofKind = (k) =>
    all.filter((e) => (k === "highlights" ? newest.has(e.note.key) || savedStar(e.note) : e.type === k));
  const notes = ofKind(kind).map((e) => e.note);
  const allNotes = all.map((e) => e.note);
  const slugs = useMemo(() => slugsOf(desk.parsed.notes), [desk.parsed]);
  // its own page on the site (the address its comment thread uses too), or null while it's waiting to push: no page yet
  const pageOf = (note) =>
    waitingAt(desk.changes, note.key) || !slugs.get(note.key) ? null : threadUrl(slugs.get(note.key));

  // the comment counts, hearts and views of every post on the tabs
  const { countOf, heartsOf, countError, addCounts, refresh } = usePostStats(allNotes, slugs);

  const saved = (note) => note.fields.comments ?? "on";
  const now = (note) => changes[note.key] ?? saved(note);
  const setTo = (note, value) => {
    const next = { ...changes };
    if (value === saved(note)) delete next[note.key];
    else next[note.key] = value;
    update({ changes: next, stars });
  };
  const nowStar = (note) => stars[note.key] ?? savedStar(note);
  const setStarTo = (note, value) => {
    const next = { ...stars };
    if (value === savedStar(note)) delete next[note.key];
    else next[note.key] = value;
    update({ changes, stars: next });
  };
  const commentsChanged = (n) => changes[n.key] !== undefined && changes[n.key] !== saved(n);
  const starChanged = (n) => stars[n.key] !== undefined && stars[n.key] !== savedStar(n);
  const isChanged = (n) => commentsChanged(n) || starChanged(n);
  const changedKeys = notes.filter(isChanged);
  const matches = (f, n) =>
    (!featuredOnly || savedStar(n)) &&
    (f === "all" ? true : f === "changed" ? changedKeys.includes(n) : saved(n) === f);
  const shown = notes.filter((n) => matches(filter, n)).slice(0, limit ?? Infinity);
  const tally = (f) => notes.filter((n) => matches(f, n)).length;

  // what's sent: the changes on both tabs
  const change = {
    kind: "comments",
    settings: allNotes.filter(isChanged).map((n) => ({
      noteKey: n.key,
      ...(commentsChanged(n) && { comments: changes[n.key] }),
      ...(starChanged(n) && { featured: stars[n.key] }),
    })),
  };
  const count = change.settings.length;
  // Before a change that turns comments off is reviewed, the counts of those posts are checked on the server, as the kept
  // ones can be up to an hour old: a post that has had a comment since keeps its setting, with a notice, and isn't sent
  const [offCheck, setOffCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  const review = async () => {
    const goingOff = allNotes.filter((n) => commentsChanged(n) && changes[n.key] === "off");
    if (!goingOff.length) return onReview(change, { after: reset });
    setChecking(true);
    setOffCheck(null);
    try {
      const now = await commentCounts(
        goingOff.map((n) => slugs.get(n.key)),
        { fresh: true },
      );
      addCounts(now);
      const commented = goingOff.filter((n) => (now.get(slugs.get(n.key)) ?? 0) > 0);
      if (!commented.length) return onReview(change, { after: reset });
      const next = { ...changes };
      for (const n of commented) delete next[n.key];
      update({ changes: next, stars });
      setOffCheck(
        `${commented.map((n) => named(n).heading).join(", ")} ${commented.length === 1 ? "has" : "have"} comments now, so ` +
          `${commented.length === 1 ? "its setting is" : "their settings are"} back as saved. Nothing was sent.`,
      );
    } catch (e) {
      setOffCheck(`Couldn't check the comments before turning them off: ${e.message} Nothing was sent.`);
    } finally {
      setChecking(false);
    }
  };

  // what the preview steps through: the list as shown, or from Home's few, every post, newest first
  const stepped = limit ? allNotes : shown;
  // every post's comments, hearts and views afresh (not only those shown: the kept counts are every post's), from a browser's
  // reload arrow: in Home's panel's header, and by the filters on the Posts page
  const startRefreshAll = () => {
    setRefreshingAll(true);
    refresh(allNotes).finally(() => setRefreshingAll(false));
  };
  const reloadIcon = refreshingAll ? (
    <View style={s.reload}>
      <ActivityIndicator size="small" color={colors.accent} accessibilityLabel="Refreshing counts" />
    </View>
  ) : (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Refresh counts"
      onPress={startRefreshAll}
      style={({ pressed, hovered }) => [s.reload, (pressed || hovered) && s.reloadPressed]}
    >
      <Icon name="reload" color={colors["button-ink"]} size={18} />
    </Pressable>
  );

  const previewAt = stepped.findIndex((n) => n.key === previewKey);
  const previewed = previewAt >= 0 ? stepped[previewAt] : notes.find((n) => n.key === previewKey);

  const sendBar = (
    <View style={s.bar}>
      <View style={tw`flex-row items-center justify-between`}>
        <Text style={s.barCount}>
          {count === 0 ? "No changes yet" : count === 1 ? "1 change waiting" : `${count} changes waiting`}
        </Text>
        {count > 0 && <Button kind="link" small title="Undo all" onPress={() => update({ changes: {}, stars: {} })} />}
      </View>
      <Button
        kind="green"
        title={count === 0 ? "Review and send" : `Review and send ${count === 1 ? "1 change" : `${count} changes`}`}
        disabled={count === 0 || checking}
        onPress={review}
      />
    </View>
  );

  return (
    <View style={tw`gap-3`}>
      {!!limit && header?.(reloadIcon)}
      {!limit && (
        <>
          <View accessibilityRole="tablist" style={[tw`flex-row gap-2`, s.tabs]}>
            {[
              ["highlights", "Highlights"],
              ["update", "Updates"],
              ["blog", "Blog posts"],
            ].map(([k, label]) => {
              const on = kind === k;
              return (
                <Pressable
                  key={k}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    setKind(k);
                    setFilter(defaultFilter(k));
                    setPreviewKey(null);
                  }}
                  style={[s.tab, on && s.tabOn]}
                >
                  <Text style={on ? s.tabTextOn : s.tabText}>
                    {`${label} `}
                    <Text style={s.tabCount}>{ofKind(k).length}</Text>
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View accessibilityRole="tablist" style={s.filterInset}>
            <View style={s.grid}>
              {[FILTERS, ["all", "changed"]].map((line, r) => (
                <View key={r} style={[tw`flex-row`, r > 0 && s.gridBottom]}>
                  {line.map((f, i) => {
                    const on = filter === f;
                    return (
                      <Pressable
                        key={f}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: on }}
                        onPress={() => setFilter(f)}
                        style={[tw`flex-1`, s.cell, i > 0 && s.cellLine, on && s.cellOn]}
                      >
                        <Text style={on ? s.cellTextOn : r > 0 ? s.cellTextView : s.cellText}>
                          {`${{ ...LABEL, all: "All", changed: "Changed" }[f]} ${tally(f)}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
            {/* Featured only (not on Highlights, which is what /trackside/ shows), and the reload arrow at the right */}
            <View style={tw`flex-row items-center justify-between gap-2`}>
              {kind !== "highlights" ? (
                <Checkbox value={featuredOnly} onChange={setFeaturedOnly} label="Featured only" />
              ) : (
                <View />
              )}
              {reloadIcon}
            </View>
          </View>
        </>
      )}
      {offCheck && <Notice tone="problem">{offCheck}</Notice>}
      {countError && (
        <Notice tone="problem">{`Couldn't get the comment counts: ${countError} Off stays greyed out.`}</Notice>
      )}
      {count > 0 && (
        <Link title={`${count === 1 ? "1 change" : `${count} changes`} waiting · Review and send`} onPress={review} />
      )}

      {shown.length === 0 ? (
        <Body mute>Nothing here.</Body>
      ) : (
        <View style={s.list}>
          {shown.map((note) => {
            const changed = changedKeys.includes(note);
            return (
              // a press anywhere its own controls (the star, Undo) don't take opens the preview, which changes the setting
              <PostCard
                key={note.key}
                note={note}
                setting={now(note)}
                comments={countOf(note)}
                hearts={heartsOf(note)}
                featured={nowStar(note)}
                onFeatured={(v) => setStarTo(note, v)}
                // on Home, every one is in the newest 10, so it isn't said
                newest={!limit && newest.has(note.key)}
                changed={changed}
                waiting={!!waitingAt(desk.changes, note.key)}
                onPress={() => setPreviewKey(note.key)}
              >
                {changed && (
                  <View style={tw`flex-row items-center justify-between`}>
                    <Text style={s.changedNote}>
                      {`Changed from ${[
                        commentsChanged(note) && LABEL[saved(note)],
                        starChanged(note) && (savedStar(note) ? "Featured" : "Not featured"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}`}
                    </Text>
                    <Button
                      kind="link"
                      small
                      title="Undo"
                      onPress={() => {
                        const c = { ...changes },
                          st = { ...stars };
                        delete c[note.key];
                        delete st[note.key];
                        update({ changes: c, stars: st });
                      }}
                    />
                  </View>
                )}
              </PostCard>
            );
          })}
        </View>
      )}

      {!limit && sendBar}

      {previewed && (
        <Preview
          note={previewed}
          place={{ at: previewAt, of: stepped.length }}
          onStep={(by) => stepped[previewAt + by] && setPreviewKey(stepped[previewAt + by].key)}
          value={now(previewed)}
          onChange={(v) => setTo(previewed, v)}
          count={countOf(previewed)}
          hearts={heartsOf(previewed)}
          url={pageOf(previewed)}
          featured={nowStar(previewed)}
          onFeatured={(v) => setStarTo(previewed, v)}
          // the star and comments changed here stay in their draft, so going off to edit the post loses nothing
          onEdit={() => {
            setPreviewKey(null);
            onOpen({ type: previewed.fields.post ? "blog" : "update", key: previewed.key });
          }}
          // an update (not a blog post) on its day, or the night after it until 7 AM: an addendum can still go under it
          onAddendum={
            onAddendum && !previewed.fields.post && previewed.fields.summary && inAddendumWindow(previewed, nowKey())
              ? () => {
                  setPreviewKey(null);
                  onAddendum(previewed.key);
                }
              : undefined
          }
          onRefresh={() => refresh([previewed])}
          onClose={() => setPreviewKey(null)}
        />
      )}
    </View>
  );
}
