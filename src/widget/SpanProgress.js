// The Span progress widget, for the Home Screen and CarPlay: how far the Clayton Clipper is through its span, when each stage was
// first reported, and the latest post's views, hearts and comments. A companion to the check-in widget (CheckIn.js, whose comments say how a
// widget's function is run), with nothing to tap: a tap opens the app. What it shows is lib/glance.js's.
import { Chart, HStack, Image, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
  resizable,
  widgetAccentedRenderingMode,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget } from "expo-widgets";
import { gantry } from "./logo.js";

// the gantry goes to iOS with the layout, as text, like the check-in widget's logo (withVelocity in CheckIn.js)
const withGantry = (layout) =>
  typeof layout === "string"
    ? `(() => {\nconst widgetGantry = ${JSON.stringify(gantry)};\nreturn ${layout}\n})()`
    : layout;

const SpanProgress = (props, environment) => {
  "widget";
  // the app's colours: ink, mute, panel and button-line (theme/tw.js), the gold of Trackside's dates (--date in its
  // app.css), and the site's progress purple
  // (PROGRESS_COLOUR in molund/omc5's src/lib/layerSwitches.js)
  const purple = "#8473a8";
  const c =
    environment.colorScheme === "dark"
      ? { ink: "#e6eaed", mute: "#a3adb5", gold: "#c9a456", panel: "#1d2329", line: "#656c76" }
      : { ink: "#1f2933", mute: "#5b6670", gold: "#86682b", panel: "#ffffff", line: "#818b98" };
  const text = (size, weight, color) => [
    font({ size, weight }),
    foregroundStyle(color),
    lineLimit(1),
    minimumScaleFactor(0.7),
  ];
  const small = environment.widgetFamily === "systemSmall";
  const large = environment.widgetFamily === "systemLarge";
  const whole = [
    padding({ all: small ? 11 : 14 }),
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

  // a ring of slices, each filled or faint
  const ring = (slices, size, inner, inset, label) => (
    <Chart
      type="pie"
      data={slices.map(({ y, on }, i) => ({ x: String(i), y, color: on ? purple : `${c.line}59` }))}
      showGrid={false}
      animate={false}
      pieStyle={{ innerRadius: inner, angularInset: inset, opacity: 1 }}
      modifiers={[frame({ width: size, height: size }), accessibilityLabel(label)]}
    />
  );
  // the span's cycle: a slice for each of its stages, filled once it's reached, around the site's gantry
  const donut = (size) => (
    <ZStack>
      {ring(
        Array.from({ length: props.total }, (_, i) => ({ y: 1, on: i < props.done })),
        size,
        0.78,
        props.total > 1 ? 1 : 0,
        `Stage ${props.done} of ${props.total}`,
      )}
      <Image
        uiImage={widgetGantry}
        modifiers={[
          resizable(),
          widgetAccentedRenderingMode("fullColor"),
          frame({ width: Math.round(size * 0.57), height: Math.round(size * 0.57) }),
          accessibilityLabel("Clayton Clipper"),
        ]}
      />
    </ZStack>
  );
  // how far through a stage a check-in said it was, as in the app
  const completion = (percent, size) =>
    percent >= 0
      ? ring(
          [
            { y: percent, on: true },
            { y: 100 - percent, on: false },
          ],
          size,
          0.45,
          0,
          `${percent}% complete`,
        )
      : null;

  // when the stage it's at was first reported. The check-in widget beside it has the span and the stage, so they aren't said here
  const [month, date, ...time] = (props.since ?? "").split(" ");
  const heading = (label, day, clock) =>
    props.since ? (
      <VStack alignment="leading" spacing={0}>
        <HStack spacing={4}>
          <Text modifiers={text(label, "semibold", c.mute)}>{`Stage ${props.done}/${props.total} since`}</Text>
          {completion(props.percent, label)}
        </HStack>
        <Text modifiers={text(day, "bold", c.gold)}>{`${month} ${date}`}</Text>
        <Text modifiers={text(clock, "regular", c.mute)}>{time.join(" ")}</Text>
      </VStack>
    ) : null;
  // the stages before it, each when it was first reported, newest first, with the span only on an earlier one's
  const log = (rows, size) => (
    <VStack spacing={0} modifiers={[frame({ maxHeight: Infinity })]}>
      {(props.log ?? []).slice(0, rows).map(({ span, step, when, percent }, i) => (
        <HStack key={String(i)} spacing={small ? 3 : large ? 8 : 6} modifiers={[frame({ maxHeight: Infinity })]}>
          {span === props.span ? null : <Text modifiers={text(size, "semibold", c.mute)}>{String(span)}</Text>}
          <Text modifiers={text(size, "medium", c.ink)}>{step}</Text>
          {completion(percent, size)}
          <Spacer minLength={2} />
          <Text modifiers={text(size, "regular", c.mute)}>{when}</Text>
        </HStack>
      ))}
    </VStack>
  );
  // the latest post's counts, once they've come
  const short = (n) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(n < 9950 ? 1 : 0)}K`);
  const stat = (icon, n, name) => (
    <HStack spacing={3} modifiers={[accessibilityLabel(`${n} ${name}`)]}>
      <Image systemName={icon} modifiers={[font({ size: small ? 9 : 12 }), foregroundStyle(c.mute)]} />
      <Text modifiers={text(small ? 10 : 12, "semibold", c.ink)}>{short(n)}</Text>
    </HStack>
  );
  const stats = props.stats ? (
    <HStack spacing={small ? 10 : 12}>
      {small ? null : <Text modifiers={text(12, "regular", c.mute)}>Latest post</Text>}
      {small ? null : <Spacer minLength={2} />}
      {stat("eye", props.stats.views, "views")}
      {stat("heart", props.stats.hearts, "hearts")}
      {stat("bubble.left", props.stats.comments, "comments")}
    </HStack>
  ) : null;

  if (small || large)
    return (
      <VStack alignment="leading" spacing={small ? 5 : 10} modifiers={whole}>
        <HStack alignment="top" spacing={4}>
          {small ? heading(10, 19, 11) : heading(14, 28, 15)}
          <Spacer minLength={2} />
          {small ? donut(50) : donut(84)}
        </HStack>
        {small ? log(4, 8.5) : log(9, 13)}
        {stats}
      </VStack>
    );
  return (
    <HStack alignment="top" spacing={16} modifiers={whole}>
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[frame({ width: 104, maxHeight: Infinity, alignment: "topLeading" })]}
      >
        {heading(11, 20, 12)}
        <Spacer minLength={4} />
        {donut(72)}
      </VStack>
      <VStack alignment="leading" spacing={6}>
        {log(5, 11)}
        {stats}
      </VStack>
    </HStack>
  );
};

export default createWidget("SpanProgress", withGantry(SpanProgress), {});
