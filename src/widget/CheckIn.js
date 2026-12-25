// The check-in widget, for the Home Screen and CarPlay (which shows the small size): the Clayton Clipper's span and step, and a
// button that logs the next step. The function below is compiled apart from the app ("widget") and runs inside iOS's widget
// process: it can use only its props and @expo/ui, nothing else from this file or the app. A tap runs its button's onPress there, with the
// app closed, and what that returns is kept with the widget as its new props. The app gives it the steps (lib/checkInWidget.js)
// and takes its taps (state/desk.js) whenever it's open.
import { Button, HStack, Image, RoundedRectangle, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  buttonBorderShape,
  buttonStyle,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget } from "expo-widgets";

const CheckIn = (props, environment) => {
  "widget";
  // the app's colours (theme/tw.js): ink, mute, line, accent, accent-ink and panel
  const c =
    environment.colorScheme === "dark"
      ? { ink: "#e6eaed", mute: "#a3adb5", line: "#39424b", accent: "#6cb4f0", onAccent: "#0c1117", panel: "#1d2329" }
      : { ink: "#1f2933", mute: "#5b6670", line: "#cbd2d9", accent: "#0b5fa5", onAccent: "#ffffff", panel: "#ffffff" };
  const text = (size, weight, color) => [
    font({ size, weight }),
    foregroundStyle(color),
    lineLimit(1),
    minimumScaleFactor(0.7),
  ];
  const whole = [
    frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: "topLeading" }),
    containerBackground(c.panel, "widget"),
  ];
  const steps = props.steps ?? [];
  const taps = props.taps ?? [];
  const last = taps[taps.length - 1];
  const at = last ? last.step : 0;
  const here = steps[at];
  const next = steps[at + 1];

  if (!here)
    return (
      <VStack alignment="leading" spacing={4} modifiers={whole}>
        <Text modifiers={text(17, "semibold", c.ink)}>Leash Log</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle(c.mute)]}>Open the app once to start.</Text>
      </VStack>
    );

  // each button's target says where the gantry was when it was drawn, so a second tap on an old picture does nothing
  const from = `${taps.length}:${here.span}:${here.stage}`;
  const log = (step) => () => ({
    taps: [...taps, { step, span: steps[step].span, stage: steps[step].stage, tapped: Date.now() }],
  });
  const small = environment.widgetFamily === "systemSmall";
  const main = next ? (
    <Button
      target={`next:${from}`}
      onPress={log(at + 1)}
      modifiers={[buttonStyle("borderedProminent"), buttonBorderShape("capsule"), tint(c.accent)]}
    >
      <Text modifiers={[...text(15, "semibold", c.onAccent), frame({ maxWidth: Infinity, minHeight: 24 })]}>
        {small ? next.log : next.number === 1 ? next.log : `Log ${next.label.toLowerCase()}`}
      </Text>
    </Button>
  ) : null;
  const round = (target, icon, label, onPress) => (
    <Button
      target={target}
      onPress={onPress}
      modifiers={[buttonStyle("bordered"), buttonBorderShape("circle"), tint(c.accent), accessibilityLabel(label)]}
    >
      <Image systemName={icon} modifiers={[font({ size: 15, weight: "semibold" }), frame({ width: 20, height: 20 })]} />
    </Button>
  );
  const again = round(`again:${from}`, "checkmark", "Log the same step again", log(at));
  const undo = last ? round(`undo:${from}`, "arrow.uturn.backward", "Undo", () => ({ taps: taps.slice(0, -1) })) : null;

  if (small)
    return (
      <VStack alignment="leading" spacing={0} modifiers={whole}>
        <HStack alignment="top" spacing={4}>
          <VStack alignment="leading" spacing={0}>
            <Text modifiers={text(13, "regular", c.mute)}>Span</Text>
            <Text modifiers={text(34, "bold", c.ink)}>{String(here.span)}</Text>
          </VStack>
          <Spacer minLength={0} />
          {undo ?? again}
        </HStack>
        <Text modifiers={text(15, "semibold", c.accent)}>{here.label}</Text>
        <Spacer minLength={2} />
        {main}
      </VStack>
    );

  // a tap's time, as its check-in will have it: BC time, UTC−7 all year, to the nearest quarter hour
  const when = (ms) => {
    const d = new Date(Math.round(ms / 900000) * 900000 - 7 * 3600000);
    const h = d.getUTCHours();
    const day = ["Sun", "Mon", "Tues", "Wed", "Thurs", "Fri", "Sat"][d.getUTCDay()];
    return `${day} ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  const waiting = (props.waiting ?? 0) + taps.length;
  return (
    <VStack alignment="leading" spacing={0} modifiers={whole}>
      <HStack alignment="firstTextBaseline" spacing={8}>
        <Text modifiers={text(28, "bold", c.ink)}>{`Span ${here.span}`}</Text>
        <Spacer minLength={0} />
        {waiting ? <Text modifiers={text(13, "semibold", c.accent)}>{`${waiting} to push`}</Text> : null}
      </HStack>
      <HStack spacing={10}>
        <Text modifiers={text(15, "semibold", c.accent)}>{here.label}</Text>
        <Text modifiers={text(15, "regular", c.mute)}>{last ? when(last.tapped) : (props.since ?? "")}</Text>
      </HStack>
      <Spacer minLength={4} />
      <HStack spacing={4}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <RoundedRectangle
            key={String(n)}
            cornerRadius={3}
            modifiers={[foregroundStyle(n <= here.number ? c.accent : c.line), frame({ height: 8 })]}
          />
        ))}
      </HStack>
      <Spacer minLength={4} />
      <HStack spacing={8}>
        {main}
        {again}
        {undo}
      </HStack>
    </VStack>
  );
};

export default createWidget("CheckIn", CheckIn, { steps: [], taps: [] });
