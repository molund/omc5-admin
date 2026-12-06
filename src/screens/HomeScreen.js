// Home: where the Leash Log opens. The progress card as the site shows it now (with a Debug link to the Velocity page), GitHub sync (the Leash Log's copy and its waiting changes), a button for
// each way to add something, and the newest posts (the Posts page's cards), with the way to all of them, and the latest position to edit (older ones aren't edited here). Each button opens its page (App.js), and Back comes
// home again.
import { useMemo } from "react";
import { View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import { listEntries, positionName, recentUpdates } from "../lib/entries.js";
import { stamp } from "../lib/time.js";
import { Body, Button, Label, Panel } from "../components/ui.js";
import { Outbox } from "../components/Outbox.js";
import { CardPreview } from "../components/CardPreview.js";
import { cardFor } from "../lib/card.js";
import { TracksideScreen } from "./TracksideScreen.js";

const RECENT = 3; // the posts shown, newest first

const looks = (tw) => ({
  // the Posts panel's way to all of them, set off under its few posts by a line
  postsFoot: tw`border-t border-line pt-3`,
});

/**
 * @param {object} props
 * @param {(page: string) => void} props.go Opens a page: "move", "update", "followup", "blog", "cardtext", "velocity", "posts" or
 *   "settings".
 * @param {(change: object) => void} props.onEdit Reopens a waiting change.
 * @param {(target: object) => void} props.onOpen Opens a saved entry.
 * @param {(change: object, opts: object) => void} props.onReview Reviews the posts' star and comments changes.
 */
export function HomeScreen({ go, onEdit, onOpen, onReview }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  // a follow-up adds to an update from today or yesterday (blog posts don't count)
  const canFollowUp = recentUpdates(desk.parsed).length > 0;
  // the newest position: the only one there's ever reason to change from here
  const latest = listEntries(desk.parsed, desk.deskEntries).find((e) => e.type === "position");
  const add = (title, page, icon, disabled) => (
    <Button title={title} icon={icon} disabled={disabled} style={tw`flex-1`} onPress={() => go(page)} />
  );
  return (
    <View style={tw`gap-3.5`}>
      {/* the card as the working copy leaves it, drawn like the site's; Debug opens the Velocity page */}
      {desk.text != null && (
        <CardPreview
          card={cardFor(desk.text, desk.deskText)}
          label="The card shows"
          live
          right={<Button kind="link" small title="Debug ›" onPress={() => go("velocity")} />}
        />
      )}
      <Outbox onSettings={() => go("settings")} onEdit={onEdit} />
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
      <Panel>
        <Label>Posts</Label>
        <TracksideScreen limit={RECENT} onReview={onReview} onOpen={onOpen} />
        <View style={s.postsFoot}>
          <Button title="All posts ›" onPress={() => go("posts")} />
        </View>
      </Panel>
      {latest && (
        <Panel>
          <Label>Latest position</Label>
          <Body small mute>
            {[stamp(latest.key), positionName(latest)].filter(Boolean).join(" · ")}
          </Body>
          <Button title="Edit position ›" onPress={() => onOpen({ type: "position", key: latest.key })} />
        </Panel>
      )}
      <Panel>
        <Label>Progress card</Label>
        <Body small mute>
          Change the card's text, or how long it shows, without posting anything.
        </Body>
        <Button title="Edit card text ›" onPress={() => go("cardtext")} />
      </Panel>
    </View>
  );
}
