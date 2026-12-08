// The GitHub sync bar: pinned to the top of every page (App.js hands it to the frame), saying where the Leash Log's
// changes are: up to date, some waiting (with Push), on their way to main, live, or a problem, with the GitHub mark and a
// badge on it in the state's colour. Pressing it opens the GitHub sync panel (SyncPanel: the Outbox) at the top of whatever
// page is showing, pushing the page down, and pressing it again closes it; its Push opens the panel on the push's
// confirmation, so a push still asks first (and on the phone, Face ID). There's no Push during a review, nor while the
// panel's open (its own button pushes). While it waits for an answer (changes to push, a problem, or Done once they're
// live), the panel opens by itself (useSyncState's `asks`), until it's closed.
import { useContext, useEffect, useMemo } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import { asOf, toKey } from "../lib/time.js";
import { BackContext } from "./backContext.js";
import { LandingContext, Outbox } from "./Outbox.js";
import { Button } from "./ui.js";
import { Icon } from "./Icon";

const PHONE = Platform.OS !== "web";
const WEEK = 7 * 24 * 60 * 60 * 1000;

const looks = (tw) => ({
  bar: tw`min-h-10 rounded-md border border-line bg-panel px-3`,
  problemBar: tw`min-h-10 rounded-md border border-del-ink bg-del px-3`,
  pressed: tw`opacity-70`,
  text: tw`text-sm text-ink`,
  strong: tw`text-sm font-semibold text-ink`,
  // the detail, on a line of its own under the words, so nothing's ever cut off
  more: tw`text-xs text-mute`,
  problemMore: tw`text-xs text-del-ink`,
  problemText: tw`text-sm font-semibold text-del-ink`,
  chevron: tw`text-base text-mute`,
  // the badge on the GitHub mark's corner: green when there's nothing to do, gold when changes wait, blue on the way, red for
  // a problem. Ringed in the bar's own colour, so it stands clear of the mark
  badge: [tw`absolute h-3 w-3 rounded-full border-2 border-panel`, { right: -3, bottom: -3 }],
  badgeProblem: tw`border-del`,
  tone: { ok: tw`bg-green`, waiting: tw`bg-date`, going: tw`bg-accent`, problem: tw`bg-del-ink` },
});

/** What the bar says now: { tone: "ok" | "waiting" | "going" | "problem", words, more, push, done, busy }. */
function stateOf(desk, landing) {
  const p = desk.push;
  const count = desk.changes.length;
  const waiting = `${count} change${count === 1 ? "" : "s"} waiting`;
  if (!desk.kept) return { tone: "problem", words: "Not kept on this device", more: "push before closing" };
  // main's files are from a newer build: this one can't push what's waiting (lib/format.js)
  if (count && desk.tooNew.length)
    return { tone: "problem", words: "Update the Leash Log to push", more: "tap for details" };
  if (desk.changes.some((c) => desk.results.get(c.id)?.ok === false))
    return { tone: "problem", words: "A change doesn't fit", more: "tap for details" };
  if (p?.via === "github") {
    const stage = landing?.status.stage ?? (p.landed ? "deploying" : "waiting");
    if (stage === "failed") return { tone: "problem", words: "Push failed", more: "tap for details" };
    if (stage === "deploy-failed")
      return { tone: "problem", words: "The site's deploy failed", more: "tap for details" };
    if (stage === "live") return { tone: "ok", words: "Live on the site", done: true };
    // landed changes have gone from the list, so what's left can be pushed on top while the site deploys
    if (stage === "deploying")
      return count
        ? { tone: "waiting", words: waiting, push: true }
        : { tone: "going", words: "On main · deploying…", busy: true };
    return { tone: "going", words: "Landing on main…", busy: true };
  }
  if (p)
    return { tone: "going", words: p.kind === "push" ? "Sent to Claude Code…" : "Refreshing from main…", busy: true };
  if (PHONE && desk.tokenInfo?.expiresAt && new Date(desk.tokenInfo.expiresAt) - Date.now() < WEEK)
    return count
      ? { tone: "waiting", words: waiting, more: "token expiring", push: true }
      : { tone: "waiting", words: "GitHub token expiring", more: "see Settings" };
  if (count) return { tone: "waiting", words: waiting, push: true };
  const from = desk.meta?.syncedAt ? asOf(toKey(new Date(desk.meta.syncedAt))) : null;
  return { tone: "ok", words: "Up to date", more: from ? `copy from ${from}` : "" };
}

/**
 * What the bar says now (stateOf), or null before the Leash Log's copy is read, with `asks`: whether it's waiting for an answer
 * (Push, a problem, Done), and `key`, which changes with what it says.
 */
export function useSyncState() {
  const desk = useDesk();
  const landing = useContext(LandingContext);
  if (!desk.ready) return null;
  const st = stateOf(desk, landing);
  return {
    ...st,
    asks: st.tone === "problem" || !!st.push || !!st.done,
    key: `${st.tone}:${st.words}:${st.more ?? ""}`,
  };
}

/**
 * @param {object} props
 * @param {boolean} props.open Whether the panel is open under it.
 * @param {() => void} props.onToggle Opens or closes the panel.
 * @param {() => void} props.onPush Opens the panel on the push's confirmation.
 * @param {boolean} [props.canPush] False during a review: the bar shows no Push then.
 */
export function SyncBar({ open, onToggle, onPush, canPush = true }) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  const st = useSyncState();
  if (!st) return null;
  const problem = st.tone === "problem";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`GitHub sync: ${st.words}${st.more ? `, ${st.more}` : ""}`}
      accessibilityState={{ expanded: open }}
      onPress={onToggle}
      style={({ pressed }) => [problem ? s.problemBar : s.bar, pressed && s.pressed]}
    >
      <View style={tw`min-h-10 flex-row items-center gap-2 py-1`}>
        {/* the GitHub mark in the text colour, with the state's badge */}
        <View style={tw`relative`}>
          <Icon name="github" color={problem ? colors["del-ink"] : colors.ink} size={20} />
          <View style={[s.badge, problem && s.badgeProblem, s.tone[st.tone]]} />
        </View>
        <View style={tw`flex-1`}>
          <Text style={problem ? s.problemText : st.tone === "ok" ? s.text : s.strong}>{st.words}</Text>
          {st.more ? (
            <Text style={problem ? s.problemMore : s.more}>{st.more[0].toUpperCase() + st.more.slice(1)}</Text>
          ) : null}
        </View>
        {st.busy && <ActivityIndicator size="small" color={colors.accent} />}
        {/* with the panel open, its own button pushes */}
        {st.push && canPush && !open && <Button kind="green" small title="Push" onPress={onPush} />}
        {st.done && <Button kind="link" small title="Done" onPress={() => desk.setPush(null)} />}
        <Text style={s.chevron}>{open ? "▾" : "›"}</Text>
      </View>
    </Pressable>
  );
}

/**
 * The GitHub sync panel, at the top of the page under the bar: the Outbox. Opened from the bar (`toTop`), it scrolls the page
 * back to the top, where it is; opening by itself, it leaves the page where it is. Its other props are the Outbox's.
 */
export function SyncPanel({ toTop, ...props }) {
  const frame = useContext(BackContext);
  useEffect(() => {
    if (toTop) frame?.toTop?.();
  }, []);
  return <Outbox {...props} />;
}
