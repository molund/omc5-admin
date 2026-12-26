// The check-in widget, for the Home Screen and CarPlay (which shows the small size): the Clayton Clipper's span, and a button
// for each of the nine steps of its cycle. The function below is compiled apart from the app ("widget") and runs inside iOS's
// widget process: it can use only its props and @expo/ui, nothing else from this file or the app. A tap runs its button's
// onPress there, with the app closed, and what that returns is kept with the widget as its new props. The app gives it the
// steps (lib/checkInWidget.js) and takes its taps (state/desk.js) whenever it's open.
import { Button, HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  background,
  buttonStyle,
  clipShape,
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
    // iOS's own margins are off (contentMarginsDisabled in app.json), for bigger buttons
    padding({ top: 9, bottom: 11, horizontal: 11 }),
    frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: "topLeading" }),
    containerBackground(c.panel, "widget"),
  ];
  const steps = props.steps ?? [];
  const stages = props.stages ?? [];
  const taps = props.taps ?? [];
  const last = taps[taps.length - 1];
  const at = last ? last.step : 0;
  const here = steps[at];

  if (!here || !stages.length)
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
  // tinted, or on a see-through background, iOS draws every colour as one, so only see-through fills leave the words readable
  const tinted = !!environment.widgetRenderingMode && environment.widgetRenderingMode !== "fullColor";

  // Every step of the cycle, always in the same place. From the step it's at on, they're this span's; the ones it has passed
  // are the next span's. A step that can't be logged on its span (on a double girder one, say) is dimmed, with no button;
  // one left out for in-place casting says so.
  const nextSpan = here.span + 1;
  const arrivalOnly = steps[at + 1]?.span === nextSpan && here.number === 1;
  const cell = ({ name, label }, i) => {
    const number = i + 1;
    const span = number < here.number || (number === 1 && arrivalOnly) ? nextSpan : here.span;
    const step = steps.findIndex((s, k) => k >= at && s.span === span && s.number === number);
    const isNext = step === at + 1;
    const color = isNext && !tinted ? c.onAccent : step === at ? c.accent : c.ink;
    const cast = step < 0 && (props.cast ?? []).includes(`${span}:${number}`);
    const over = step === at ? "Now" : (step > at || cast) && span === nextSpan ? `Span ${span}` : "";
    const face = (
      <VStack
        spacing={0}
        modifiers={[
          frame({ maxWidth: Infinity, maxHeight: Infinity }),
          background(tinted ? (isNext ? "#ffffff66" : "#ffffff26") : isNext ? c.accent : c.line),
          clipShape("roundedRectangle", 8),
          opacity(cast ? 0.6 : step < 0 ? 0.35 : 1),
        ]}
      >
        {over ? <Text modifiers={text(small ? 8 : 9, "medium", color)}>{over}</Text> : null}
        <Text modifiers={[...text(small ? 11 : 12, "semibold", color), padding({ horizontal: 2 })]}>
          {cast ? (small ? "Cast" : "Cast in place") : small ? name : label}
        </Text>
      </VStack>
    );
    return step < 0 ? (
      face
    ) : (
      <Button
        target={`log${number}:${from}`}
        onPress={log(step)}
        modifiers={[buttonStyle("plain"), accessibilityLabel(`Log span ${span}, ${label}`)]}
      >
        {face}
      </Button>
    );
  };
  const cells = stages.map(cell);
  const grid = (
    <VStack spacing={4}>
      <HStack spacing={4}>{cells.slice(0, 3)}</HStack>
      <HStack spacing={4}>{cells.slice(3, 6)}</HStack>
      <HStack spacing={4}>{cells.slice(6, 9)}</HStack>
    </VStack>
  );
  const undo = last ? (
    <Button
      target={`undo:${from}`}
      onPress={() => ({ taps: taps.slice(0, -1) })}
      modifiers={[buttonStyle("plain"), accessibilityLabel("Undo")]}
    >
      <Image
        systemName="arrow.uturn.backward.circle.fill"
        modifiers={[font({ size: 22 }), foregroundStyle(c.accent), frame({ width: 32, height: 24 })]}
      />
    </Button>
  ) : null;

  // a tap's time, as its check-in will have it: BC time, UTC−7 all year, to the nearest quarter hour
  const when = (ms) => {
    const d = new Date(Math.round(ms / 900000) * 900000 - 7 * 3600000);
    const h = d.getUTCHours();
    const day = ["Sun", "Mon", "Tues", "Wed", "Thurs", "Fri", "Sat"][d.getUTCDay()];
    return `${day} ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  const waiting = (props.waiting ?? 0) + taps.length;
  return (
    <VStack alignment="leading" spacing={4} modifiers={whole}>
      <HStack spacing={8} modifiers={[frame({ height: 24 }), padding({ horizontal: 4 })]}>
        <Text modifiers={text(small ? 17 : 20, "bold", c.ink)}>{`Span ${here.span}`}</Text>
        {small ? null : (
          <Text modifiers={text(13, "regular", c.mute)}>{last ? when(last.tapped) : (props.since ?? "")}</Text>
        )}
        <Spacer minLength={0} />
        {waiting && !small ? <Text modifiers={text(13, "semibold", c.accent)}>{`${waiting} to push`}</Text> : null}
        {undo}
      </HStack>
      {grid}
    </VStack>
  );
};

export default createWidget("CheckIn", CheckIn, { steps: [], taps: [] });
