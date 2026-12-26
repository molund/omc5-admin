// The Velocity widget, for the Home Screen and CarPlay: the Clayton Clipper's spans a week, and how they've gone over six weeks. A
// companion to the check-in widget (CheckIn.js, whose comments say how a widget's function is run), with nothing to tap: a
// tap opens the app. What it shows is lib/glance.js's.
import { Chart, HStack, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget } from "expo-widgets";

const Velocity = (props, environment) => {
  "widget";
  // the app's colours (theme/tw.js): ink, mute, accent and panel
  const c =
    environment.colorScheme === "dark"
      ? { ink: "#e6eaed", mute: "#a3adb5", accent: "#6cb4f0", panel: "#1d2329" }
      : { ink: "#1f2933", mute: "#5b6670", accent: "#0b5fa5", panel: "#ffffff" };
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
  if (!props.velocity)
    return (
      <VStack alignment="leading" spacing={4} modifiers={whole}>
        <Text modifiers={text(17, "semibold", c.ink)}>Velocity</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle(c.mute)]}>Open Leash Log once to start.</Text>
      </VStack>
    );

  const small = environment.widgetFamily === "systemSmall";
  const points = props.points ?? [];
  const last = points.length - 1;
  // from 0 up, like Trackside's: the area, the line, and a dot on the velocity now. They're three charts of the same points,
  // since each is of one kind, so they line up
  const plain = { showGrid: false, animate: false };
  const chart =
    last > 0 ? (
      <VStack spacing={2} modifiers={[accessibilityLabel(`Velocity from ${props.from} to ${props.to}`)]}>
        <ZStack modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity })]}>
          <Chart {...plain} type="area" data={points} areaStyle={{ color: `${c.accent}26` }} />
          <Chart {...plain} type="line" data={points} lineStyle={{ color: c.accent, width: 2, pointSize: 0 }} />
          <Chart
            {...plain}
            type="point"
            data={points.map((p, i) => ({ ...p, color: i === last ? c.accent : "#00000000" }))}
            pointStyle={{ pointSize: 50 }}
          />
        </ZStack>
        <HStack>
          <Text modifiers={text(small ? 9 : 11, "regular", c.mute)}>{props.from}</Text>
          <Spacer minLength={4} />
          <Text modifiers={text(small ? 9 : 11, "regular", c.mute)}>{props.to}</Text>
        </HStack>
      </VStack>
    ) : null;
  const was = props.was ? `was ${props.was}` : "";

  if (small)
    return (
      <VStack alignment="leading" spacing={0} modifiers={whole}>
        <HStack alignment="firstTextBaseline" spacing={6}>
          <Text modifiers={text(28, "bold", c.ink)}>{props.velocity}</Text>
          <Text modifiers={text(11, "regular", c.mute)}>{was}</Text>
        </HStack>
        <Text modifiers={[...text(12, "semibold", c.mute), padding({ bottom: 6 })]}>spans a week</Text>
        {chart}
      </VStack>
    );
  return (
    <HStack alignment="top" spacing={16} modifiers={whole}>
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[frame({ width: 96, maxHeight: Infinity, alignment: "topLeading" })]}
      >
        <Text modifiers={text(36, "bold", c.ink)}>{props.velocity}</Text>
        <Text modifiers={text(13, "semibold", c.mute)}>spans a week</Text>
        <Text modifiers={text(12, "regular", c.mute)}>{was}</Text>
        <Spacer minLength={0} />
        <Text modifiers={text(13, "semibold", c.ink)}>{`Span ${props.span}`}</Text>
        <Text modifiers={text(12, "regular", c.accent)}>{props.step}</Text>
      </VStack>
      {chart}
    </HStack>
  );
};

export default createWidget("Velocity", Velocity, {});
