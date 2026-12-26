// The Span progress widget, for the Home Screen and CarPlay: how far through its cycle the Clayton Clipper is on its span, with the
// latest check-ins on the bigger sizes. A companion to the check-in widget (CheckIn.js, whose comments say how a widget's
// function is run), with nothing to tap: a tap opens the app. What it shows is lib/glance.js's.
import { HStack, RoundedRectangle, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  opacity,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget } from "expo-widgets";

const SpanProgress = (props, environment) => {
  "widget";
  // the app's colours (theme/tw.js): ink, mute, accent, panel and button-line
  const c =
    environment.colorScheme === "dark"
      ? { ink: "#e6eaed", mute: "#a3adb5", accent: "#6cb4f0", panel: "#1d2329", line: "#656c76" }
      : { ink: "#1f2933", mute: "#5b6670", accent: "#0b5fa5", panel: "#ffffff", line: "#818b98" };
  const text = (size, weight, color) => [
    font({ size, weight }),
    foregroundStyle(color),
    lineLimit(1),
    minimumScaleFactor(0.7),
  ];
  const whole = [
    padding({ all: 14 }),
    frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: "topLeading" }),
    containerBackground(c.panel, "widget"),
  ];
  if (!props.span)
    return (
      <VStack alignment="leading" spacing={4} modifiers={whole}>
        <Text modifiers={text(17, "semibold", c.ink)}>Span progress</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle(c.mute)]}>Open Leash Log once to start.</Text>
      </VStack>
    );

  const small = environment.widgetFamily === "systemSmall";
  const large = environment.widgetFamily === "systemLarge";
  // a block for each step of the span: solid once it's reached, and a faint one still to come, so it isn't told by hue alone
  const blocks = (height) => (
    <HStack spacing={3} modifiers={[frame({ height }), accessibilityLabel(`Step ${props.done} of ${props.total}`)]}>
      {Array.from({ length: props.total }, (_, i) => (
        <RoundedRectangle
          key={String(i)}
          cornerRadius={3}
          modifiers={[foregroundStyle(i < props.done ? c.accent : c.line), opacity(i < props.done ? 1 : 0.35)]}
        />
      ))}
    </HStack>
  );
  const next = props.next ? `Next: ${props.next}` : "";

  if (small)
    return (
      <VStack alignment="leading" spacing={2} modifiers={whole}>
        <Text modifiers={text(24, "bold", c.ink)}>{`Span ${props.span}`}</Text>
        <Text modifiers={text(14, "semibold", c.accent)}>{props.step}</Text>
        <Text modifiers={text(11, "regular", c.mute)}>{props.since}</Text>
        <Spacer minLength={4} />
        {blocks(16)}
        <Text modifiers={[...text(11, "regular", c.mute), padding({ top: 4 })]}>{next}</Text>
      </VStack>
    );

  // the latest check-ins, newest first
  const rows = (props.recent ?? []).slice(0, large ? 7 : 3).map(({ span, step, day, time }, i) => (
    <HStack key={String(i)} spacing={10} modifiers={[frame({ maxHeight: Infinity })]}>
      <Text modifiers={text(large ? 14 : 12, "semibold", c.mute)}>{String(span)}</Text>
      <Text modifiers={text(large ? 14 : 12, "medium", c.ink)}>{step}</Text>
      <Spacer minLength={4} />
      <Text modifiers={text(large ? 13 : 12, "regular", c.mute)}>{`${day}, ${time}`}</Text>
    </HStack>
  ));
  return (
    <VStack alignment="leading" spacing={large ? 8 : 6} modifiers={whole}>
      <HStack alignment="firstTextBaseline" spacing={8}>
        <Text modifiers={text(large ? 26 : 20, "bold", c.ink)}>{`Span ${props.span}`}</Text>
        <Text modifiers={text(large ? 16 : 14, "semibold", c.accent)}>{props.step}</Text>
        <Spacer minLength={4} />
        <Text modifiers={text(12, "regular", c.mute)}>{props.since}</Text>
      </HStack>
      {blocks(large ? 20 : 14)}
      {large ? <Text modifiers={text(13, "regular", c.mute)}>{next}</Text> : null}
      <VStack spacing={0} modifiers={[frame({ maxHeight: Infinity })]}>
        {rows}
      </VStack>
    </VStack>
  );
};

export default createWidget("SpanProgress", SpanProgress, {});
