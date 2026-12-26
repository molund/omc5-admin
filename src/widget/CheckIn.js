// The check-in widget, for the Home Screen and CarPlay (which shows the small size): the Clayton Clipper's span, and a button
// for each step of its cycle, two rows at a time. The function below is compiled apart from the app ("widget") and runs inside iOS's
// widget process: it can use only its props and @expo/ui, nothing else from this file or the app. A tap runs its button's
// onPress there, with the app closed, and what that returns is kept with the widget as its new props. The app gives it the
// steps (lib/checkInWidget.js) and takes its check-in (state/desk.js) whenever it's open. There's one check-in at a time, in
// `taps`: until it's pushed, picking another step takes its place, and Undo takes it away.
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
  multilineTextAlignment,
  opacity,
  padding,
  resizable,
  strokeBorder,
  widgetAccentedRenderingMode,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget } from "expo-widgets";
// by name: the build that hands iOS the layout has no Babel helpers, which a default import needs
import { LOGO_RATIO, gitHubMark, logo } from "./logo.js";
import { velocityCode } from "./velocityCode.js";

// The layout goes to iOS as text, and the velocity's calculation (lib/widgetVelocity.js) goes with it, as `widgetVelocity`, and
// the logo and GitHub's mark, as `widgetLogo`. Run anywhere else, it's still a function.
const withVelocity = (layout) =>
  typeof layout === "string"
    ? `(() => {${velocityCode}\nconst widgetLogo = ${JSON.stringify({ uri: logo, ratio: LOGO_RATIO, gitHub: gitHubMark })};\nreturn ${layout}\n})()`
    : layout;

const CheckIn = (props, environment) => {
  "widget";
  // the app's colours (theme/tw.js): ink, mute, accent and panel, then its buttons' (button-bg, button-line, button-ink), Discard's
  // red (del-ink), and the green one's
  const c =
    environment.colorScheme === "dark"
      ? {
          ink: "#e6eaed",
          mute: "#a3adb5",
          accent: "#6cb4f0",
          panel: "#1d2329",
          fill: "#212830",
          line: "#656c76",
          words: "#f0f6fc",
          red: "#f2a69d",
          green: "#3c904b",
        }
      : {
          ink: "#1f2933",
          mute: "#5b6670",
          accent: "#0b5fa5",
          panel: "#ffffff",
          fill: "#eff2f5",
          line: "#818b98",
          words: "#1f2328",
          red: "#a1261b",
          green: "#3c904b",
        };
  // every size below is drawn 5% smaller
  const text = (size, weight, color, lines = 1) => [
    font({ size: size * 0.95, weight }),
    foregroundStyle(color),
    lineLimit(lines),
    minimumScaleFactor(0.7),
  ];
  const whole = [
    // iOS's own margins are off (contentMarginsDisabled in app.json), for bigger buttons. In CarPlay iOS takes the background
    // away, and with no edge to keep clear of, it's the full height
    padding(
      (environment.showsContainerBackground ?? true) ? { top: 9, bottom: 11, horizontal: 11 } : { horizontal: 11 },
    ),
    frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: "topLeading" }),
    containerBackground(c.panel, "widget"),
  ];
  const steps = props.steps ?? [];
  const stages = props.stages ?? [];
  const taps = props.taps ?? [];
  const last = taps[taps.length - 1];
  // a push of its own that's under way; one that never answered is over after a minute
  const pushing = !!props.pushing && Date.now() - props.pushing < 60000;
  // where the gantry is without the widget's check-in, which is what the buttons go by, and where it is with it
  const base = steps[0];
  const here = last ? steps[last.step] : base;

  if (!here || !stages.length)
    return (
      <VStack alignment="leading" spacing={4} modifiers={whole}>
        <Text modifiers={text(17, "semibold", c.ink)}>Leash Log</Text>
        <Text modifiers={[font({ size: 13 * 0.95 }), foregroundStyle(c.mute)]}>Open the app once to start.</Text>
      </VStack>
    );

  // each button's target says where the gantry was when it was drawn, so a second tap on an old picture does nothing
  const from = `${base.span}:${base.stage}:${last ? last.tapped : 0}`;
  const small = environment.widgetFamily === "systemSmall";
  // tinted, or on a see-through background, iOS draws every colour as one, so only see-through fills leave the words readable
  const tinted = !!environment.widgetRenderingMode && environment.widgetRenderingMode !== "fullColor";

  // the app's button (components/ui.js): its fill, thin border and corners, and faded when it's off
  const buttonLook = ({ fill = c.fill, line = c.line, lineWidth = 1, off = false } = {}) => [
    background(tinted ? "#ffffff26" : fill),
    clipShape("roundedRectangle", 6),
    strokeBorder({ content: line, style: { lineWidth }, shape: "roundedRectangle", cornerRadius: 6 }),
    opacity(off ? 0.5 : 1),
  ];

  // The cycle in rows of three, each step always in the same column, from the row the gantry is at on into the spans after it.
  // A row with nothing to log in it is left out (a double girder span has only its arrival). They go by the step without
  // the widget's check-in, so every button stays where it is until that's pushed. A step that can't be logged is dimmed,
  // with no button: one that's passed on the gantry's span is ticked, and one left out for in-place casting says so.
  const rows = [];
  steps.forEach(({ span, number }) => {
    const third = Math.floor((number - 1) / 3);
    const end = rows[rows.length - 1];
    if (!end || end.span !== span || end.third !== third) rows.push({ span, third });
  });
  // Two rows at a time. `row` is the first one showing, once it has been paged; until then it's the page with the check-in on it.
  const lastStart = Math.max(0, rows.length - 2);
  const pickedRow = last
    ? rows.findIndex((r) => r.span === here.span && r.third === Math.floor((here.number - 1) / 3))
    : 0;
  const start = Math.min(lastStart, props.row >= 0 ? props.row : Math.max(0, pickedRow - (pickedRow % 2)));
  const showing = rows.slice(start, start + 2);

  // what the last push came to goes with the next tap
  const heard = { failed: "", note: "" };
  // the step that's already picked keeps its time
  const log = (step) => () =>
    last && last.step === step
      ? {}
      : {
          ...heard,
          taps: [{ step, span: steps[step].span, stage: steps[step].stage, tapped: Date.now() }],
          row: start,
        };
  const cell = (span, number) => {
    const { name, label } = stages[number - 1];
    const step = steps.findIndex((s) => s.span === span && s.number === number);
    // two are outlined: the step that's picked, in blue with blue words, and the one the gantry is at, in the words' own colour
    // and two thirds as thick, until it's picked itself (checked in at again)
    const picked = !!last && step === last.step;
    const outlined = picked || step === 0;
    const color = picked ? c.accent : c.words;
    const cast = step < 0 && (props.cast ?? []).includes(`${span}:${number}`);
    const passed = step < 0 && !cast && span === base.span && number < base.number;
    const over = `${small ? "" : "Span "}${span}${passed ? " ✓" : ""}`;
    const face = (
      <VStack
        spacing={0}
        modifiers={[
          frame({ maxWidth: Infinity, maxHeight: Infinity }),
          ...buttonLook({ line: outlined ? color : c.line, lineWidth: picked ? 1.5 : 1, off: step < 0 }),
        ]}
      >
        <Text modifiers={text(11, "medium", color)}>{over}</Text>
        <Text
          modifiers={[
            ...text(small ? 9 : 12, "semibold", color, small ? 2 : 1),
            multilineTextAlignment("center"),
            padding({ horizontal: small ? 1 : 2 }),
          ]}
        >
          {cast ? (small ? "Cast in\nplace" : "Cast in place") : small ? name : label}
        </Text>
      </VStack>
    );
    const key = String(number);
    return step < 0 || pushing ? (
      <HStack key={key}>{face}</HStack>
    ) : (
      <Button
        key={key}
        target={`log${span}-${number}:${from}`}
        onPress={log(step)}
        modifiers={[buttonStyle("plain"), accessibilityLabel(`${picked ? "Logged" : "Log"} span ${span}, ${label}`)]}
      >
        {face}
      </Button>
    );
  };
  const grid = (
    <VStack spacing={4}>
      {showing.map(({ span, third }) => (
        <HStack key={`${span}-${third}`} spacing={4}>
          {[1, 2, 3].map((n) => cell(span, third * 3 + n))}
        </HStack>
      ))}
    </VStack>
  );

  // the pages: back (up) and on (down). The last one may be only a row further on, so that it has two rows: back from it is
  // that row again
  const page = (name, icon, label, to) => {
    const face = (
      <HStack modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity }), ...buttonLook({ off: to === start })]}>
        <Image systemName={icon} modifiers={[font({ size: 12, weight: "semibold" }), foregroundStyle(c.words)]} />
      </HStack>
    );
    return to === start ? (
      face
    ) : (
      <Button
        target={`${name}:${start}:${from}`}
        onPress={() => ({ row: to })}
        modifiers={[buttonStyle("plain"), accessibilityLabel(label)]}
      >
        {face}
      </Button>
    );
  };
  // Push, beside them while a step is picked, if it may (Settings): the native code (scripts/widgetPush.swift) pushes when
  // `pushing` is set. It's the app's green button (theme/tw.js), the same in light and dark
  const pushFace = (words, on) => (
    <HStack
      spacing={small ? 3 : 5}
      modifiers={[
        frame({ maxWidth: Infinity, maxHeight: Infinity }),
        ...buttonLook(on ? { fill: c.green, line: c.green } : { off: true }),
      ]}
    >
      {on ? (
        <Image
          uiImage={widgetLogo.gitHub}
          modifiers={[resizable(), frame({ width: small ? 11 : 13, height: small ? 11 : 13 })]}
        />
      ) : null}
      <Text modifiers={text(small ? 11 : 12, "semibold", on && !tinted ? "#ffffff" : c.words)}>{words}</Text>
    </HStack>
  );
  const push =
    !last || !props.push ? null : pushing ? (
      pushFace("Pushing…", false)
    ) : props.push === "app" ? (
      pushFace("Push in app", false)
    ) : (
      <Button
        target={`push:${from}`}
        onPress={() => ({ ...heard, pushing: Date.now() })}
        modifiers={[buttonStyle("plain"), accessibilityLabel("Push to GitHub")]}
      >
        {pushFace("Push", true)}
      </Button>
    );
  const undo =
    last && !pushing ? (
      <Button
        target={`undo:${from}`}
        onPress={() => ({ ...heard, taps: [], row: start })}
        modifiers={[buttonStyle("plain"), accessibilityLabel("Undo")]}
      >
        <Image
          systemName="arrow.uturn.backward"
          modifiers={[
            font({ size: 12, weight: "bold" }),
            foregroundStyle(c.red),
            frame({ width: 28, height: 24 }),
            ...buttonLook(),
          ]}
        />
      </Button>
    ) : null;
  const pager = (
    <HStack spacing={4} modifiers={[frame({ height: 22 })]}>
      {page("back", "chevron.up", "Earlier steps", Math.max(0, start - (start % 2 || 2)))}
      {page("on", "chevron.down", "Later steps", Math.min(lastStart, start + 2))}
      {push}
    </HStack>
  );

  // a tap's time, as its check-in will have it: BC time, UTC−7 all year, to the nearest quarter hour
  const when = (ms) => {
    const d = new Date(Math.round(ms / 900000) * 900000 - 7 * 3600000);
    const h = d.getUTCHours();
    const day = ["Sun", "Mon", "Tues", "Wed", "Thurs", "Fri", "Sat"][d.getUTCDay()];
    return `${day} ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  const since = last ? when(last.tapped) : (props.since ?? "");
  // or what the last push came to
  const time = props.failed ? props.failed : props.note && !last ? `${props.note} · ${since}` : since;
  // "Thu 11:15 AM" for "Thurs 11:15 AM", to fit beside Undo on the small one
  const shortDay = (t) => t.replace(/\b(Tue|Thu)[a-z]+/, "$1");
  // a push on its way to the site, until it's live (lib/widgetTrack.js): blue, and a tap checks on it at once
  const tracking = !!props.tracking && !!props.note && !last && !props.failed;
  const timeLine = (
    <Text modifiers={text(small ? 9 : 11, "regular", (last && !props.failed) || tracking ? c.accent : c.mute)}>
      {small ? shortDay(time) : time}
    </Text>
  );
  const waiting = (props.waiting ?? 0) + (last ? 1 : 0);
  // the velocity as it is, or, in blue, as it will be with the check-in that's picked
  let spansPerWeek = "";
  try {
    spansPerWeek = props.log ? widgetVelocity.velocityFrom(props.log, last ?? null) : "";
  } catch {
    // the rest of the widget works without it
  }
  // the site's logo, in its own colours on a tinted Home Screen too, where it would be a white shape. The small one has no room
  // for it beside Undo, which takes its place while a step is picked
  const logoHeight = small ? 24 : 32;
  const mark = (
    <Image
      uiImage={widgetLogo.uri}
      modifiers={[
        resizable(),
        widgetAccentedRenderingMode("fullColor"),
        frame({ width: Math.round(logoHeight * widgetLogo.ratio), height: logoHeight }),
        accessibilityLabel("Clayton Clipper"),
      ]}
    />
  );
  return (
    <VStack alignment="leading" spacing={4} modifiers={whole}>
      <HStack
        spacing={small ? 5 : 8}
        modifiers={[frame({ height: small ? 26 : 32 }), padding({ leading: small ? 2 : 4 })]}
      >
        <VStack alignment="leading" spacing={0}>
          <HStack alignment="firstTextBaseline" spacing={small ? 5 : 8}>
            {/* what the pick changes is blue: the time and the velocity, and the span when the step is on another one */}
            <Text
              modifiers={text(small ? 12 : 15, "semibold", here.span === base.span ? c.ink : c.accent)}
            >{`Span ${here.span}`}</Text>
            {spansPerWeek ? (
              <Text modifiers={text(small ? 11 : 13, "semibold", last ? c.accent : c.mute)}>
                {`${spansPerWeek}${small ? "/wk" : " spans/wk"}`}
              </Text>
            ) : null}
          </HStack>
          {tracking ? (
            <Button
              target={`check:${from}:${time}`}
              onPress={() => ({ checked: Date.now() })}
              modifiers={[buttonStyle("plain"), accessibilityLabel(`${props.note} Check again`)]}
            >
              {timeLine}
            </Button>
          ) : (
            timeLine
          )}
        </VStack>
        <Spacer minLength={0} />
        {waiting && !small ? <Text modifiers={text(13, "semibold", c.accent)}>{`${waiting} to push`}</Text> : null}
        {undo}
        {small && undo ? null : mark}
      </HStack>
      {grid}
      {pager}
    </VStack>
  );
};

export default createWidget("CheckIn", withVelocity(CheckIn), { steps: [], taps: [] });
