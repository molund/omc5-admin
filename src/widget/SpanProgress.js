// The Span progress widget, for the Home Screen and CarPlay: how far the Clayton Clipper is through its span, and when each
// stage was first reported. A companion to the check-in widget (CheckIn.js, whose comments say how a
// widget's function is run), and a tap anywhere on it turns it from the time since the stage it's at to the time since the gantry arrived at the span, and
// back. What it shows is lib/glance.js's.
import { Button, Chart, HStack, Image, RoundedRectangle, Spacer, Text, VStack } from "@expo/ui/swift-ui";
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
  opacity,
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
  // the span's cycle: a piece for each of its stages, filled once it's reached, and how many
  const bar = (
    <HStack spacing={small ? 6 : 10} modifiers={[accessibilityLabel(`Stage ${props.done} of ${props.total}`)]}>
      <HStack spacing={small ? 2 : 3}>
        {Array.from({ length: props.total }, (_, i) => (
          <RoundedRectangle
            key={String(i)}
            cornerRadius={2}
            modifiers={[
              foregroundStyle(i < props.done ? purple : c.line),
              opacity(i < props.done ? 1 : 0.35),
              frame({ maxWidth: Infinity }),
              frame({ height: small ? 8 : large ? 14 : 10 }),
            ]}
          />
        ))}
      </HStack>
      <Text modifiers={text(small ? 11 : large ? 15 : 12, "semibold", c.ink)}>{`${props.done}/${props.total}`}</Text>
    </HStack>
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
  const since = (day, under) =>
    from.since ? (
      <VStack alignment="leading" spacing={0}>
        {/* on one line, but for the medium one's narrow column */}
        {(small || large ? [from.since] : [`${weekday} ${month} ${date}`, time.join(" ")]).map((line) => (
          <Text key={line} modifiers={text(day, "bold", c.ink)}>
            {line}
          </Text>
        ))}
        {elapsed ? (
          <Text modifiers={[...text(under, "semibold", c.ink), accessibilityLabel(inWords)]}>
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
  // along the bottom: the bar, and the site's logo, in its own colours on a tinted Home Screen too
  const logoHeight = small ? 24 : large ? 36 : 28;
  const foot = (
    <HStack spacing={small ? 8 : 14}>
      {bar}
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
        <VStack alignment="leading" spacing={small ? 1 : 0}>
          {stage(small ? 11 : 14)}
          {small ? since(14, 11) : since(28, 15)}
        </VStack>
        {small ? log(4, 8.5) : log(9, 13)}
        {foot}
      </VStack>
    ));
  return page((modifiers) => (
    <VStack alignment="leading" spacing={6} modifiers={modifiers}>
      <HStack alignment="top" spacing={16}>
        <VStack
          alignment="leading"
          spacing={0}
          modifiers={[frame({ width: 104, maxHeight: Infinity, alignment: "topLeading" })]}
        >
          {stage(11)}
          {since(18, 12)}
        </VStack>
        {log(5, 11)}
      </HStack>
      {foot}
    </VStack>
  ));
};

export default createWidget("SpanProgress", withLogo(SpanProgress), {});
