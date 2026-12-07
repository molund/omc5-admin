// "Turn it into an update" and "Turn it into an addendum", for a check-in: a new one, a waiting one reopened, or a pushed one
// being edited. The addendum link is only there when the check-in's time stamp, as it's set, falls in an update's addendum
// window (updateForAddendum in lib/entries.js).
import { View } from "react-native";
import { useTw } from "../theme/tw.js";
import { Link } from "./ui.js";

/**
 * @param {object} props
 * @param {object} [props.under] The update an addendum would go under, or nothing when there isn't one.
 * @param {() => void} props.onUpdate
 * @param {() => void} props.onAddendum
 */
export function TurnIntoLinks({ under, onUpdate, onAddendum }) {
  const { tw } = useTw();
  return (
    <View style={tw`gap-2`}>
      <Link title="Turn it into an update" onPress={onUpdate} />
      {under && <Link title="Turn it into an addendum" onPress={onAddendum} />}
    </View>
  );
}
