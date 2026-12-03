// Home: where the Leash Log opens. The gantry's velocity, GitHub sync (the Leash Log's copy and its waiting changes), a button for
// each way to add something, and the way to what's already saved. Each button opens its page (App.js), and Back comes
// home again.
import { View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import { listEntries, recentUpdates } from "../lib/entries.js";
import { Body, Button, Label, Link, Panel } from "../components/ui.js";
import { Outbox } from "../components/Outbox.js";
import { VelocityPanel } from "../components/VelocityPanel.js";
import { EntryRows } from "./EntriesScreen.js";

const RECENT = 3; // the entries shown, newest first

/**
 * @param {object} props
 * @param {(page: string) => void} props.go Opens a page: "move", "update", "followup", "blog", "cardtext", "velocity", "posts",
 *   "entries" or "settings".
 * @param {(change: object) => void} props.onEdit Reopens a waiting change.
 * @param {(target: object) => void} props.onOpen Opens a saved entry.
 */
export function HomeScreen({ go, onEdit, onOpen }) {
  const { tw } = useTw();
  const desk = useDesk();
  // a follow-up adds to an update from today or yesterday (blog posts don't count)
  const canFollowUp = recentUpdates(desk.parsed).length > 0;
  const recent = listEntries(desk.parsed, desk.deskEntries).slice(0, RECENT);
  const add = (title, page, icon, disabled) => (
    <Button title={title} icon={icon} disabled={disabled} style={tw`flex-1`} onPress={() => go(page)} />
  );
  return (
    <View style={tw`gap-3.5`}>
      <VelocityPanel onOpen={() => go("velocity")} />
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
        <Label>Edit what's saved</Label>
        {recent.length ? (
          <View>
            <EntryRows entries={recent} onOpen={onOpen} />
          </View>
        ) : (
          <Body small mute>
            Nothing has been saved yet.
          </Body>
        )}
        <Link title="All entries ›" onPress={() => go("entries")} />
      </Panel>
      <Panel>
        <Label>Progress card</Label>
        <Body small mute>
          Change the card's text, or how long it shows, without posting anything.
        </Body>
        <Button title="Edit card text ›" onPress={() => go("cardtext")} />
      </Panel>
      <Panel>
        <Label>Trackside</Label>
        <Body small mute>
          Turn comments on, off or read-only on any update or blog post, and pick which older ones are featured on
          Trackside.
        </Body>
        <Button icon="comment" title="Manage Trackside ›" onPress={() => go("posts")} />
      </Panel>
    </View>
  );
}
