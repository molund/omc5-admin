// Home: where the Leash Log opens. The progress card as the site shows it now, with how long its text shows, Check in, Advanced
// (closed: Edit card and Velocity data), and the Posts panel: Add + in its header (a menu of the kinds of post to add), the
// newest posts (the Posts page's cards), and the way to all of them. Each button opens its page (App.js), and Back comes home
// again.
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import { recentUpdates } from "../lib/entries.js";
import { shortDate, todayKey } from "../lib/time.js";
import { Body, Button, Label, Panel } from "../components/ui.js";
import { Icon } from "../components/Icon";
import { CardPreview } from "../components/CardPreview.js";
import { cardFor } from "../lib/card.js";
import { TracksideScreen } from "./TracksideScreen.js";

const RECENT = 3; // the posts shown, newest first

// whether Advanced is open: kept while the Leash Log runs, so it's still open on the way back from its pages, and closed
// again the next time it opens
let advancedOpen = false;

const looks = (tw) => ({
  // the Posts panel's way to all of them, set off under its few posts by a line
  postsFoot: tw`border-t border-line pt-3`,
  // Advanced's line: small and muted, so its pages stay out of the way
  advanced: tw`py-1 text-sm font-semibold text-mute`,
  // Add +'s menu, under it: a row for each way to add something
  addMenu: tw`rounded-md border border-line bg-panel`,
  addOption: tw`border-t border-line px-3 py-2.5`,
  addOptionFirst: tw`px-3 py-2.5`,
  addOptionText: tw`text-sm font-semibold text-button-ink`,
  pressed: tw`opacity-80`,
  off: tw`opacity-50`,
});

/**
 * @param {object} props
 * @param {(page: string) => void} props.go Opens a page: "move", "update", "followup", "blog", "editcard", "velocity", "posts" or
 *   "settings".
 * @param {(target: object) => void} props.onOpen Opens a saved entry.
 * @param {(change: object, opts: object) => void} props.onReview Reviews the posts' star and comments changes.
 */
export function HomeScreen({ go, onOpen, onReview }) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  const [adding, setAdding] = useState(false);
  const card = desk.text != null ? cardFor(desk.text, desk.deskText) : null;
  const [advanced, setAdvanced] = useState(advancedOpen);
  const toggleAdvanced = () => setAdvanced((advancedOpen = !advanced));
  // a follow-up adds to an update from today or yesterday (blog posts don't count)
  const canFollowUp = recentUpdates(desk.parsed).length > 0;
  const add = (title, page, icon, disabled) => (
    <Button title={title} icon={icon} disabled={disabled} style={tw`flex-1`} onPress={() => go(page)} />
  );
  const ADDS = [
    { title: "Update", page: "update", icon: "fileLines" },
    {
      title: "Addendum",
      page: "followup",
      icon: "messageArrowDown",
      off: !canFollowUp && "An addendum needs an update from today or yesterday to add to.",
    },
    { title: "Blog post", page: "blog", icon: "file" },
  ];
  return (
    <View style={tw`gap-3.5`}>
      {/* the card as the working copy leaves it, drawn like the site's, and how long its text shows */}
      {card && (
        <View style={tw`gap-1.5`}>
          <CardPreview card={card} label="" live />
          <Body small mute>
            {card.text
              ? `Card text shows until the end of ${card.cardTextUntil === todayKey() ? "today" : shortDate(card.cardTextUntil)}`
              : "No card text: the card shows only the figures"}
          </Body>
        </View>
      )}
      {/* the one thing added most, and not a post: its own button, by the card it moves */}
      <Button title="Check in" icon="crosshair" onPress={() => go("move")} />
      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: advanced }}
          onPress={toggleAdvanced}
          style={tw`self-start`}
        >
          <Text style={s.advanced}>{`${advanced ? "▾" : "▸"} Advanced`}</Text>
        </Pressable>
        {advanced && (
          <View style={tw`mt-2 flex-row gap-2`}>
            {add("Edit card", "editcard", "wrench")}
            {add("Velocity data", "velocity", "hourglassLine")}
          </View>
        )}
      </View>
      <Panel>
        <TracksideScreen
          limit={RECENT}
          onReview={onReview}
          onOpen={onOpen}
          onAddendum={(key) => go("followup", { under: key })}
          header={(reload) => (
            <>
              <Label
                right={
                  <View style={tw`flex-row items-center gap-1.5`}>
                    {reload}
                    <Button small title={adding ? "Add −" : "Add +"} label="Add" onPress={() => setAdding((a) => !a)} />
                  </View>
                }
              >
                Posts
              </Label>
              {adding && (
                <View style={s.addMenu} accessibilityRole="menu">
                  {ADDS.map((a, i) => (
                    <Pressable
                      key={a.page}
                      accessibilityRole="menuitem"
                      disabled={!!a.off}
                      onPress={() => go(a.page)}
                      style={({ pressed, hovered }) => [
                        i ? s.addOption : s.addOptionFirst,
                        (pressed || hovered) && !a.off && s.pressed,
                        a.off && s.off,
                      ]}
                    >
                      <View style={tw`flex-row items-center gap-2`}>
                        <Icon name={a.icon} size={16} color={colors["button-ink"]} />
                        <View style={tw`flex-1`}>
                          <Text style={s.addOptionText}>{a.title}</Text>
                          {a.off && (
                            <Body small mute>
                              {a.off}
                            </Body>
                          )}
                        </View>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            </>
          )}
        />
        <View style={s.postsFoot}>
          <Button title="All posts ›" onPress={() => go("posts")} />
        </View>
      </Panel>
    </View>
  );
}
