// The Span progress widget, for the Home Screen and CarPlay: how far the Clayton Clipper is through its span, when each stage was
// first reported, and the latest post's views, hearts and comments. A companion to the check-in widget (CheckIn.js, whose comments say how a
// widget's function is run), and a tap anywhere on it turns it from the time since the stage it's at to the time since the gantry arrived at the span, and
// back. What it shows is lib/glance.js's.
import { Button, Chart, HStack, Image, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  buttonStyle,
  containerBackground,
  contentShape,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
  resizable,
  shapes,
  widgetAccentedRenderingMode,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget } from "expo-widgets";
import { LOGO_RATIO, logo } from "./logo.js";

// the logo goes to iOS with the layout, as text, like the check-in widget's (withVelocity in CheckIn.js)
const withLogo = (layout) =>
  typeof layout === "string"
    ? `(() => {\nconst widgetSiteLogo = ${JSON.stringify({ uri: logo, ratio: LOGO_RATIO })};\nreturn ${layout}\n})()`
    : layout;

const SpanProgress = (props, environment) => {
  "widget";
  // the app's colours: ink, mute, panel and button-line (theme/tw.js), and the site's progress purple
  // (PROGRESS_COLOUR in molund/omc5's src/lib/layerSwitches.js)
  const purple = "#8473a8";
  const c =
    environment.colorScheme === "dark"
      ? { ink: "#e6eaed", mute: "#a3adb5", panel: "#1d2329", line: "#656c76" }
      : { ink: "#1f2933", mute: "#5b6670", panel: "#ffffff", line: "#818b98" };
  const text = (size, weight, color) => [
    font({ size, weight }),
    foregroundStyle(color),
    lineLimit(1),
    minimumScaleFactor(0.7),
  ];
  const small = environment.widgetFamily === "systemSmall";
  const large = environment.widgetFamily === "systemLarge";
  const inside = [
    padding({ all: small ? 11 : 14 }),
    frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: "topLeading" }),
  ];
  const whole = [...inside, containerBackground(c.panel, "widget")];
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
  // the span's cycle: a slice for each of its stages, filled once it's reached, and how many
  const donut = (size, words) => (
    <ZStack>
      {ring(
        Array.from({ length: props.total }, (_, i) => ({ y: 1, on: i < props.done })),
        size,
        0.66,
        props.total > 1 ? 1 : 0,
        `Stage ${props.done} of ${props.total}`,
      )}
      <Text modifiers={text(words, "semibold", c.ink)}>{`${props.done}/${props.total}`}</Text>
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

  // what it's timed from: the stage it's at, or, turned by a tap (`fromArrival`, kept with the widget), its arrival at the span
  const from = props.fromArrival && props.arrival ? props.arrival : props;
  const turned = from !== props;
  const page = (face) =>
    props.arrival ? (
      <Button
        target={`turn:${turned}`}
        onPress={() => ({ fromArrival: !turned })}
        modifiers={[buttonStyle("plain"), containerBackground(c.panel, "widget")]}
      >
        {face([...inside, contentShape(shapes.rectangle())])}
      </Button>
    ) : (
      face(whole)
    );

  // the span and that stage, and when it was first reported. From the arrival (or while that's the stage it's at), it's how long the
  // gantry has been there
  const heading =
    turned || props.sinceAt === props.arrival?.sinceAt
      ? `On span ${props.span} since`
      : `${props.span} ${props.step} since`;
  const [weekday, month, date, ...time] = (from.since ?? "").split(" ");
  const stage = (size) =>
    from.since ? (
      <HStack spacing={4}>
        <Text modifiers={text(size, "semibold", c.mute)}>{heading}</Text>
        {completion(from.percent, size)}
      </HStack>
    ) : null;
  // how long ago that is, to the nearest quarter hour, when iOS shows this: it's drawn ahead for each one (LeashLogClock in
  // scripts/widgetPush.swift)
  const minutes = from.sinceAt
    ? Math.max(0, Math.round(((environment.date ?? new Date()).getTime() - from.sinceAt) / 900000) * 15)
    : null;
  const parts =
    minutes === null
      ? []
      : [
          [Math.floor(minutes / 1440), "day"],
          [Math.floor(minutes / 60) % 24, "hour"],
          [minutes % 60, "minute"],
        ];
  // from its first unit on: "4d 0h 9m", "9m"
  const shown = parts.slice(
    Math.max(
      0,
      parts.findIndex(([n], i) => n > 0 || i === 2),
    ),
  );
  const elapsed = shown.map(([n, unit]) => `${n}${unit[0]}`).join(" ");
  const inWords = shown.map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`).join(" ");
  const since = (day, clock) =>
    from.since ? (
      <VStack alignment="leading" spacing={0}>
        <Text modifiers={text(day, "bold", c.ink)}>{`${weekday} ${month} ${date}`}</Text>
        <Text modifiers={text(clock, "regular", c.mute)}>{time.join(" ")}</Text>
        {elapsed ? (
          <Text modifiers={[...text(clock, "semibold", c.ink), accessibilityLabel(inWords)]}>
            {large ? inWords : elapsed}
          </Text>
        ) : null}
      </VStack>
    ) : null;
  // the stages before it, each when it was first reported, newest first, with its span; from the arrival, how long after it
  // each one was ("+1d 2h 15m"), or before it
  const log = (rows, size) => (
    <VStack spacing={0} modifiers={[frame({ maxHeight: Infinity })]}>
      {(from.log ?? []).slice(0, rows).map(({ span, step, when, percent }, i) => (
        <HStack key={String(i)} spacing={small ? 3 : large ? 8 : 6} modifiers={[frame({ maxHeight: Infinity })]}>
          <Text modifiers={text(size, "semibold", c.mute)}>{String(span)}</Text>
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
    <HStack spacing={small ? 7 : 12}>
      {large ? <Text modifiers={text(12, "regular", c.mute)}>Latest post</Text> : null}
      {stat("eye", props.stats.views, "views")}
      {stat("heart", props.stats.hearts, "hearts")}
      {stat("bubble.left", props.stats.comments, "comments")}
    </HStack>
  ) : null;
  // and the site's logo, in its own colours on a tinted Home Screen too
  const logoHeight = small ? 24 : large ? 36 : 28;
  const foot = (
    <HStack spacing={4}>
      {stats}
      <Spacer minLength={2} />
      <Image
        uiImage={widgetSiteLogo.uri}
        modifiers={[
          resizable(),
          widgetAccentedRenderingMode("fullColor"),
          frame({ width: Math.round(logoHeight * widgetSiteLogo.ratio), height: logoHeight }),
          accessibilityLabel("Clayton Clipper"),
        ]}
      />
    </HStack>
  );

  if (small || large)
    return page((modifiers) => (
      <VStack alignment="leading" spacing={small ? 5 : 10} modifiers={modifiers}>
        {small ? (
          // the whole width for the stage, with the donut under it
          <VStack alignment="leading" spacing={1}>
            {stage(11)}
            <HStack spacing={4}>
              {since(17, 11)}
              <Spacer minLength={2} />
              {donut(42, 11)}
            </HStack>
          </VStack>
        ) : (
          <HStack alignment="top" spacing={4}>
            <VStack alignment="leading" spacing={0}>
              {stage(14)}
              {since(28, 15)}
            </VStack>
            <Spacer minLength={2} />
            {donut(76, 18)}
          </HStack>
        )}
        {small ? log(4, 8.5) : log(9, 13)}
        {foot}
      </VStack>
    ));
  return page((modifiers) => (
    <HStack alignment="top" spacing={16} modifiers={modifiers}>
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[frame({ width: 104, maxHeight: Infinity, alignment: "topLeading" })]}
      >
        {stage(11)}
        {since(18, 12)}
        <Spacer minLength={4} />
        {donut(60, 15)}
      </VStack>
      <VStack alignment="leading" spacing={6}>
        {log(5, 11)}
        {foot}
      </VStack>
    </HStack>
  ));
};

export default createWidget("SpanProgress", withLogo(SpanProgress), {});
