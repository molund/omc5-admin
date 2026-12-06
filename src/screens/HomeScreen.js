// Home: where the Leash Log opens. The progress card as the site shows it now, with how long its text shows, a button for each way to add something, Advanced
// (closed: Edit card and Velocity details), and the newest posts (the Posts page's cards), with the way to all of them. Each
// button opens its page (App.js), and Back comes home again.
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import { recentUpdates } from "../lib/entries.js";
import { shortDate, todayKey } from "../lib/time.js";
import { Body, Button, Label, Panel } from "../components/ui.js";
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
  advancedLinks: tw`pl-4`,
});

/**
 * @param {object} props
 * @param {(page: string) => void} props.go Opens a page: "move", "update", "followup", "blog", "editcard", "velocity", "posts" or
 *   "settings".
 * @param {(target: object) => void} props.onOpen Opens a saved entry.
 * @param {(change: object, opts: object) => void} props.onReview Reviews the posts' star and comments changes.
 */
export function HomeScreen({ go, onOpen, onReview }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  const card = desk.text != null ? cardFor(desk.text, desk.deskText) : null;
  const [advanced, setAdvanced] = useState(advancedOpen);
  const toggleAdvanced = () => setAdvanced((advancedOpen = !advanced));
  // a follow-up adds to an update from today or yesterday (blog posts don't count)
  const canFollowUp = recentUpdates(desk.parsed).length > 0;
  const add = (title, page, icon, disabled) => (
    <Button title={title} icon={icon} disabled={disabled} style={tw`flex-1`} onPress={() => go(page)} />
  );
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
      <View style={tw`gap-2`}>
        <Label>Add</Label>
        <View style={tw`flex-row gap-2`}>
          {add("Position", "move", "crosshair")}
          {add("Update", "update", "fileLines")}
        </View>
        <View style={tw`flex-row gap-2`}>
          {add("Addendum", "followup", "messageArrowDown", !canFollowUp)}
          {add("Blog post", "blog", "file")}
        </View>
        {!canFollowUp && (
          <Body small mute>
            An addendum needs an update from today or yesterday to add to.
          </Body>
        )}
      </View>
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
          <View style={[tw`items-start`, s.advancedLinks]}>
            <Button kind="link" small title="Edit card ›" onPress={() => go("editcard")} />
            <Button kind="link" small title="Velocity details ›" onPress={() => go("velocity")} />
          </View>
        )}
      </View>
      <Panel>
        <Label>Posts</Label>
        <TracksideScreen limit={RECENT} onReview={onReview} onOpen={onOpen} />
        <View style={s.postsFoot}>
          <Button title="All posts ›" onPress={() => go("posts")} />
        </View>
      </Panel>
    </View>
  );
}
