// The Leash Log's building blocks, in the site's look: panels, the grey and green buttons, the segmented control, fields.
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { Alert, Linking, Modal, Platform, Pressable, Switch, Text, TextInput, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { copyText } from "../platform/clipboard";
import { writingPrompt } from "../lib/writingPrompt.js";
import { logPrompt, notePrompt } from "../lib/promptLog.js";
import { PROMPT_VERSION } from "../platform/promptVersion";
import { canKeepToken, readAIKey } from "../platform/secrets";
import { askModel, modelOf } from "../services/openrouter.js";
import { useDesk } from "../state/desk.js";
import { Icon } from "./Icon";
import { RichInput } from "./RichInput";
import { useRich } from "./richContext.js";

// Pill's silver: the same light grey and dark text in both themes, so it stands out on a dark card as on a light one (the
// text is the light theme's ink, in theme/tw.js)
const SILVER = "#cccccc";
const SILVER_INK = "#1f2933";

const looks = (tw) => ({
  splitMain: tw`rounded-r-none`,
  splitMenuButton: tw`rounded-l-none px-2.5`,
  splitMenu: tw`rounded-md border border-line bg-panel`,
  splitOption: tw`border-t border-line px-3 py-2`,
  splitOptionFirst: tw`px-3 py-2`,
  splitOptionChosen: tw`font-semibold`,
  // Confirm's dialog on the web: the page dimmed under it, the dimming the dark theme's background colour (theme/tw.js)
  confirmBackdrop: [tw`items-center justify-center p-6`, { flex: 1, backgroundColor: "rgba(20, 24, 28, 0.6)" }],
  confirmCard: [tw`gap-2 rounded-xl border border-line bg-panel p-4`, { width: "100%", maxWidth: 360 }],
  confirmTitle: tw`text-base font-semibold leading-snug text-ink`,
  confirmMessage: tw`text-sm leading-snug text-mute`,
  // Pill: a short status, in a tone
  pill: tw`rounded-full px-2 py-0.5`,
  pillText: tw`text-xs font-semibold`,
  pillTone: {
    problem: { box: tw`bg-del`, text: tw`text-del-ink` },
    warn: { box: tw`bg-warn`, text: tw`text-warn-ink` },
    mute: { box: tw`bg-code`, text: tw`text-mute` },
    silver: { box: { backgroundColor: SILVER }, text: { color: SILVER_INK } },
  },
});

/** A white panel with a hairline border. */
export function Panel({ children, style, tone }) {
  const { tw } = useTw();
  return (
    <View
      style={[
        tw`gap-2.5 rounded-lg border bg-panel p-3`,
        tone === "accent" ? tw`border-accent` : tw`border-line`,
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** A title over a field or group, in the ink colour so it is not mistaken for a watermark. */
export function Label({ children, right }) {
  const { tw } = useTw();
  return (
    <View style={tw`flex-row items-center justify-between gap-2`}>
      <Text style={tw`text-sm font-semibold text-ink`}>{children}</Text>
      {right}
    </View>
  );
}

export function Body({ children, style, mute, small, numberOfLines }) {
  const { tw } = useTw();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[tw`${small ? "text-xs" : "text-sm"} leading-snug`, mute ? tw`text-mute` : tw`text-ink`, style]}
    >
      {children}
    </Text>
  );
}

/**
 * A button: "green" for the main action, "grey" for the rest, "link" for a word in a row, "danger" for removing. `textStyle`
 * is a fixed size for its title, which then doesn't grow with the text size setting (a row that has to fit as it is).
 */
export function Button({
  title,
  onPress,
  kind = "grey",
  disabled,
  small,
  style,
  label,
  icon,
  numberOfLines,
  textStyle,
}) {
  const { tw, colors } = useTw();
  const look = {
    green: tw`border-green bg-green`,
    grey: tw`border-button-line bg-button-bg`,
    dashed: tw`border-dashed border-button-line bg-transparent`,
    link: tw`border-transparent bg-transparent px-0`,
    danger: tw`border-button-line bg-button-bg`,
  }[kind];
  const ink = {
    green: tw`text-white`,
    grey: tw`text-button-ink`,
    dashed: tw`text-button-ink`,
    link: tw`text-accent`,
    danger: tw`text-del-ink`,
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, hovered, focused }) => [
        tw`items-center justify-center rounded-md border ${small ? "px-2 py-1" : "px-3 py-2"}`,
        icon && tw`flex-row gap-1.5`,
        look,
        (pressed || hovered) && !disabled && kind !== "link" && tw`opacity-80`,
        focused && tw`border-accent`,
        disabled && tw`opacity-50`,
        style,
      ]}
    >
      {icon && (
        <Icon
          name={icon}
          size={small ? 14 : 16}
          color={{ green: "#ffffff", link: colors.accent, danger: colors["del-ink"] }[kind] ?? colors["button-ink"]}
        />
      )}
      <Text
        numberOfLines={numberOfLines}
        allowFontScaling={!textStyle}
        style={[tw`${small ? "text-xs" : "text-sm"} font-semibold`, ink, textStyle]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

/** GitHub's segmented control, as on the site's pager. An option can have an `icon` before its label. */
/**
 * A button with a menu beside it: the main part does `onPress` with the `value` option, and the arrow opens a list of the
 * `options` ({ value, label, detail }) under it, in their order, with a check on `value`; picking one calls `onPick` with it.
 * Its title and the options each keep to one line, ending in "…" when they don't fit. While it's `busy`, the main part is
 * off and the arrow becomes a stop button, calling `onStop`.
 */
export function SplitButton({
  title,
  onPress,
  options,
  value,
  onPick,
  kind = "green",
  disabled,
  menuLabel,
  busy,
  onStop,
}) {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const [open, setOpen] = useState(false);
  return (
    <View style={tw`gap-1.5`}>
      <View style={tw`flex-row gap-px`}>
        <Button
          kind={kind}
          title={title}
          numberOfLines={1}
          disabled={disabled || busy}
          onPress={onPress}
          style={[tw`flex-1`, s.splitMain]}
        />
        {busy ? (
          <Button kind={kind} icon="stop" title="" label="Stop" onPress={onStop} style={s.splitMenuButton} />
        ) : (
          <Button
            kind={kind}
            icon="chevronDown"
            title=""
            label={menuLabel}
            disabled={disabled}
            onPress={() => setOpen((o) => !o)}
            style={s.splitMenuButton}
          />
        )}
      </View>
      {open && !disabled && !busy && (
        <View style={s.splitMenu} accessibilityRole="menu">
          {options.map((o, i) => (
            <Pressable
              key={o.value}
              accessibilityRole="menuitem"
              accessibilityState={{ checked: o.value === value }}
              onPress={() => {
                setOpen(false);
                onPick(o.value);
              }}
              style={({ hovered }) => [i ? s.splitOption : s.splitOptionFirst, hovered && tw`opacity-80`]}
            >
              <View style={tw`flex-row items-center gap-2`}>
                <View style={tw`w-5`}>{o.value === value && <Icon name="check" color={colors.green} />}</View>
                <View style={tw`flex-1`}>
                  <Body numberOfLines={1} style={o.value === value && s.splitOptionChosen}>
                    {o.label}
                  </Body>
                  {o.detail && (
                    <Body small mute numberOfLines={1}>
                      {o.detail}
                    </Body>
                  )}
                </View>
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

export function Segmented({ options, value, onChange, small }) {
  const { tw, colors } = useTw();
  return (
    <View
      accessibilityRole="tablist"
      style={tw`flex-row overflow-hidden rounded-md border border-button-line bg-button-bg`}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled: !!o.disabled }}
            disabled={!!o.disabled}
            onPress={() => onChange(o.value)}
            style={[
              tw`flex-1 flex-row items-center justify-center gap-1.5 ${small ? "py-1" : "py-2"} px-1`,
              i > 0 && tw`border-l border-button-line`,
              on && tw`bg-accent`,
              o.disabled && tw`opacity-40`,
            ]}
          >
            {o.icon && (
              <Icon name={o.icon} color={on ? colors["accent-ink"] : colors["button-ink"]} size={small ? 14 : 16} />
            )}
            <Text
              style={tw`${small ? "text-xs" : "text-sm"} font-semibold ${on ? "text-accent-ink" : "text-button-ink"}`}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** − value + */
export function Stepper({ value, onMinus, onPlus, label, wide }) {
  const { tw } = useTw();
  const key = (t, f, l) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={l}
      onPress={f}
      style={({ hovered }) => [tw`w-9 items-center justify-center bg-button-bg py-1.5`, hovered && tw`opacity-80`]}
    >
      <Text style={tw`text-base font-bold text-button-ink`}>{t}</Text>
    </Pressable>
  );
  return (
    <View style={tw`flex-row items-stretch overflow-hidden rounded-md border border-line`}>
      {key("−", onMinus, `${label}: back`)}
      <View style={[tw`items-center justify-center bg-panel px-2`, { minWidth: wide ? 112 : 44 }]}>
        <Text style={tw`text-base font-semibold text-ink`}>{value}</Text>
      </View>
      {key("+", onPlus, `${label}: forward`)}
    </View>
  );
}

export function Toggle({ value, onChange, label, disabled }) {
  const { tw, colors } = useTw();
  return (
    <View style={tw`flex-row items-center justify-between gap-3`}>
      <Body>{label}</Body>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ false: colors.line, true: colors.green }}
        thumbColor={colors.panel}
        activeThumbColor={colors.panel}
      />
    </View>
  );
}

/** A box you tick, with its label beside it: only the box and the label take the press, not the whole row. */
export function Checkbox({ value, onChange, label }) {
  const { tw, colors } = useTw();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: !!value }}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [tw`flex-row items-center gap-2 self-start py-1`, pressed && tw`opacity-60`]}
    >
      <View
        style={[
          tw`h-6 w-6 items-center justify-center rounded-md border-2`,
          value ? tw`border-accent bg-accent` : tw`border-mute bg-panel`,
        ]}
      >
        {value && <Icon name="check" size={16} color={colors["accent-ink"]} />}
      </View>
      <Body>{label}</Body>
    </Pressable>
  );
}

// Which box is zoomed: one at most. A tap anywhere outside it turns it off, but a swipe doesn't, because a box that changes
// size stops the page mid-scroll.
const ZoomContext = createContext({
  active: null,
  setActive: () => {},
  inside: { current: null },
  taps: { current: new Set() },
});
const SWIPE = 10;

/** While `open`, calls `close` on a tap or click anywhere, the one that opened it not counting. */
export function useTapAway(open, close) {
  const zoom = useContext(ZoomContext);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return undefined;
    const run = () => latest.current();
    if (Platform.OS === "web") {
      // in the capture phase, which the opening click has already passed
      document.addEventListener("click", run, true);
      return () => document.removeEventListener("click", run, true);
    }
    zoom.taps.current.add(run);
    return () => zoom.taps.current.delete(run);
  }, [open]);
}

/** Around the whole desk. On the phone it sees every tap; on the web, the zoomed box listens to the document itself. */
export function ZoomScope({ children }) {
  const [active, setActive] = useState(null);
  const inside = useRef(null); // the box this touch is on, set by the box as the touch passes through it
  const start = useRef(null);
  const taps = useRef(new Set()); // what to call on a tap anywhere (useTapAway)
  const value = useMemo(() => ({ active, setActive, inside, taps }), [active]);
  const touches =
    Platform.OS === "web"
      ? {}
      : {
          onTouchStart: (e) => {
            start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
          },
          onTouchEnd: (e) => {
            const on = inside.current;
            inside.current = null;
            const moved =
              !start.current ||
              Math.hypot(e.nativeEvent.pageX - start.current.x, e.nativeEvent.pageY - start.current.y) > SWIPE;
            if (!moved) {
              setActive((a) => (a === on ? a : null));
              taps.current.forEach((f) => f());
            }
          },
          onTouchCancel: () => {
            inside.current = null;
          },
        };
  return (
    <ZoomContext.Provider value={value}>
      <View {...touches}>{children}</View>
    </ZoomContext.Provider>
  );
}

/**
 * A text field, with icons over its top right corner: one that zooms the box, and one that copies an AI prompt for its text. `writes` is what the prompt
 * asks for ("a blog intro paragraph"); without it, the text for the field by its name. `noPrompt` leaves the icon off.
 * With a `heading`, the field is one box: the title (tap it to type) and the icons share its top line, `right` going before
 * the icons, and the text goes under them. With a `title` instead, the title and the icons share a line above the box, for a
 * field inside another box. `noAi` leaves the AI prompt's icon off and keeps the zoom.
 * A `rich` field shows its bold and links as they'll look, and edits the markdown behind them; its zoom and prompt buttons
 * are on the toolbar over the keyboard instead (RichScope.js), with Bold and Link. Its Enter key calls `onEnter`, when
 * given, instead of starting a new line, and a paste with line breaks calls `onSplit(blocks, cursor)` (richText.js's
 * splitPaste). `cursorAt` is where the cursor goes when it opens with the focus. `context` gives the rest of the post the
 * text is part of (postContext's inputs, in writingPrompt.js), for the prompt. Each copied prompt is kept (promptLog.js).
 * On the phone with an OpenRouter key, the sparkle asks the model chosen in Settings instead, and puts its reply in the
 * field, with Undo under it until the text is changed again.
 */
export function Field({
  value,
  onChangeText,
  placeholder,
  multiline,
  mono,
  small,
  autoFocus,
  label,
  style,
  writes,
  noPrompt,
  secure,
  heading,
  title,
  right,
  rich,
  noAi,
  onEnter,
  onSplit,
  cursorAt,
  context,
}) {
  const { tw, colors } = useTw();
  const [copied, setCopied] = useState(null); // true for a moment after a copy; false when it was refused
  const zoom = useContext(ZoomContext);
  const id = useId();
  const zoomed = zoom.active === id;
  const box = useRef(null);
  const inputRef = useRef(null);
  const [restHeight, setRestHeight] = useState(null);
  const [focused, setFocused] = useState(false);
  const richScope = useRich();
  const [richState, setRichState] = useState(null); // { bold, link } where the cursor is, for the toolbar
  // on the web, a click outside the box; the phone's taps go through ZoomScope. The rich text toolbar isn't outside it.
  useEffect(() => {
    if (!zoomed || Platform.OS !== "web") return undefined;
    const outside = (e) => {
      if (!box.current?.contains(e.target) && !e.target.closest?.("[data-rich-toolbar]")) zoom.setActive(null);
    };
    document.addEventListener("click", outside, true);
    return () => document.removeEventListener("click", outside, true);
  }, [zoomed]);
  const toggleZoom = () => {
    zoom.setActive(zoomed ? null : id);
    if (!zoomed) inputRef.current?.focus();
  };
  const size = small ? tw`text-xs` : { fontSize: 17, lineHeight: 24 };
  const name = label ?? placeholder;
  const inputs = () => ({
    field: name,
    writes: writes ?? `the text for the "${name}" field`,
    text: value,
    context: context?.(),
  });
  const prompt = () => {
    const i = inputs();
    return writingPrompt(i.writes, i.text, i.context);
  };
  const desk = useDesk();
  // on the phone, asking the model: { writing: label } while it's asked, then { undo: the text before, label } or { error }
  const [asked, setAsked] = useState(null);
  const canAsk = canKeepToken && !!desk?.aiKeyInfo;
  // while the model is asked, the sparkle is a stop button
  const writing = !!asked?.writing;
  const stop = useRef(null); // the AbortController of the request running
  // leaving the field (or its screen) stops a request still running
  useEffect(() => () => stop.current?.abort(), []);
  const aiLabel = writing
    ? `Stop rewriting ${name}`
    : canAsk
      ? `Rewrite ${name} with AI`
      : `Copy an AI prompt for ${name}`;
  async function askAI() {
    const i = inputs();
    if (writing || !i.text.trim()) return;
    const model = modelOf(desk.aiModel);
    const prompt = writingPrompt(i.writes, i.text, i.context, true);
    // kept as test data for the AI writing feature (lib/promptLog.js), with the model, its reply and the cost
    const kept = logPrompt({ prompt, version: PROMPT_VERSION, ...i, model: model.id });
    setAsked({ writing: model.label });
    const controller = new AbortController();
    stop.current = controller;
    try {
      const key = await readAIKey();
      if (!key) throw new Error("There's no OpenRouter key on this iPhone. Add one in Settings.");
      const { text, cost } = await askModel({ key, model: model.id, prompt, signal: controller.signal });
      notePrompt(kept, { reply: text, cost });
      // one paragraph, as the prompt asks: a model's stray line breaks become spaces
      onChangeText(text.replace(/\s*\n+\s*/g, " "));
      setAsked({ undo: i.text, label: model.label });
      setCopied(true);
      setTimeout(() => setCopied(null), 1500);
    } catch (e) {
      notePrompt(kept, { error: e.message, cost: e.cost });
      // stopped on purpose: the text stays as it was, with nothing to report
      setAsked(controller.signal.aborted ? null : { error: e.message });
    } finally {
      stop.current = null;
    }
  }
  async function copyPrompt() {
    if (writing) return stop.current?.abort();
    if (canAsk) return askAI();
    if (copied === false) return setCopied(null); // a second press closes the prompt shown below
    const i = inputs();
    const text = writingPrompt(i.writes, i.text, i.context);
    // kept as test data for the AI writing feature (lib/promptLog.js), asking for the paragraph alone
    logPrompt({ prompt: writingPrompt(i.writes, i.text, i.context, true), version: PROMPT_VERSION, ...i });
    const ok = await copyText(text);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(null), 1500);
  }
  // a rich field tells the toolbar about itself while it has the focus
  useEffect(() => {
    if (!rich || !richScope) return;
    richScope.report(
      id,
      focused && {
        name,
        editor: inputRef,
        zoomed,
        toggleZoom,
        copied,
        copyPrompt,
        aiLabel,
        writing,
        noPrompt,
        ...richState,
      },
    );
  }, [rich, focused, zoomed, copied, richState, value, canAsk, writing]);
  useEffect(() => () => rich && richScope?.report(id, null), []);
  const icons = (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Zoom ${name}`}
        accessibilityState={{ selected: zoomed }}
        onPress={toggleZoom}
        style={({ hovered }) => [
          tw`h-8 items-center justify-center rounded-md px-1.5`,
          zoomed && tw`bg-accent`,
          hovered && tw`opacity-80`,
        ]}
      >
        <Icon name="glasses" size={20} color={zoomed ? colors["accent-ink"] : colors.mute} />
      </Pressable>
      {!noAi && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={aiLabel}
          onPress={copyPrompt}
          style={({ hovered }) => [tw`h-8 w-8 items-center justify-center rounded-md`, hovered && tw`opacity-80`]}
        >
          <Icon
            name={writing ? "stop" : copied ? "check" : "sparkle"}
            size={20}
            color={writing ? colors.ink : copied ? colors.green : colors.mute}
          />
        </Pressable>
      )}
    </>
  );
  const notice =
    copied === false ? (
      <View style={tw`gap-1.5 ${heading ? "px-3" : ""}`}>
        <Notice tone="problem">The copy was refused here. Select the prompt below and copy it by hand.</Notice>
        <Text selectable style={tw`rounded-md bg-code p-2.5 font-mono text-xs text-ink`}>
          {prompt()}
        </Text>
      </View>
    ) : asked ? (
      <View style={tw`gap-1.5 ${heading ? "px-3" : ""}`}>
        {asked.writing && <Body small mute>{`Writing with ${asked.writing}…`}</Body>}
        {asked.error && <Notice tone="problem">{asked.error}</Notice>}
        {asked.undo != null && (
          <Row>
            <Body small mute>{`Rewritten by ${asked.label}.`}</Body>
            <Button
              small
              title="Undo"
              onPress={() => {
                onChangeText(asked.undo);
                setAsked(null);
              }}
            />
          </Row>
        )}
      </View>
    ) : null;
  // typing after a rewrite drops its Undo, which would throw the typing away
  const changeText = (t) => {
    if (asked && !asked.writing) setAsked(null);
    onChangeText(t);
  };
  const Input = rich ? RichInput : TextInput;
  const input = (
    <Input
      ref={inputRef}
      {...(rich && { onState: setRichState, onEnter, onSplit, cursorAt })}
      onLayout={(e) => !zoomed && setRestHeight(e.nativeEvent.layout.height)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityLabel={name}
      value={value}
      onChangeText={changeText}
      placeholder={placeholder}
      placeholderTextColor={colors.mute}
      multiline={multiline}
      // on the phone a box grows with its text and never scrolls inside itself, so a swipe that starts on one scrolls the page
      scrollEnabled={!multiline}
      autoFocus={autoFocus}
      // a monospaced field is a file name or a command: no capital letters or corrections from the phone's keyboard
      autoCapitalize={mono ? "none" : "sentences"}
      autoCorrect={!mono}
      // a secret (the GitHub token): shown as dots, and kept out of the keyboard's suggestions
      secureTextEntry={secure}
      style={[
        // with a heading the box around it has the border, and shows the focus
        heading
          ? tw`bg-transparent px-3 pb-2.5 pt-0 text-ink`
          : tw`rounded-md border border-line bg-panel px-2.5 py-2 text-ink`,
        // one size, focused or not, unless it's zoomed: a box that changes size by itself stops the page mid-scroll
        size,
        mono && tw`font-mono`,
        multiline && tw`min-h-20`,
        { outlineColor: colors.accent },
        heading && { outlineStyle: "none" },
        style,
        zoomed && {
          fontSize: size.fontSize * 1.5,
          lineHeight: size.lineHeight && size.lineHeight * 1.5,
          // at least twice as tall, but free to grow on the phone; the web's box can't grow by itself, so it's set
          ...(restHeight && { minHeight: restHeight * 2, ...(Platform.OS === "web" && { height: restHeight * 2 }) }),
        },
      ]}
    />
  );
  const touch = {
    onTouchEnd: () => {
      zoom.inside.current = id;
    },
  };
  if (heading)
    return (
      <View
        ref={box}
        style={tw`rounded-lg border bg-panel ${focused || zoomed ? "border-accent" : "border-line"}`}
        {...touch}
      >
        <View style={tw`flex-row items-center gap-1 pl-3 pr-1.5 pt-1.5`}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Type in ${name}`}
            onPress={() => inputRef.current?.focus()}
            style={tw`flex-1 py-1`}
          >
            <Text style={tw`text-sm font-semibold text-ink`}>{heading}</Text>
          </Pressable>
          {right}
          {!noPrompt && !rich && icons}
        </View>
        {notice}
        {input}
      </View>
    );
  const body = (
    <>
      {!noPrompt &&
        !rich &&
        (title ? (
          <Label right={<View style={tw`flex-row gap-1`}>{icons}</View>}>{title}</Label>
        ) : (
          <View style={tw`flex-row justify-end gap-1`}>{icons}</View>
        ))}
      {notice}
      {input}
    </>
  );
  if (noPrompt) return body;
  return (
    <View ref={box} style={tw`gap-2.5`} {...touch}>
      {body}
    </View>
  );
}

/** A note under a field: "warn" for advice, "problem" for what stops a save. */
export function Notice({ children, tone = "warn" }) {
  const { tw } = useTw();
  return (
    <View style={tw`rounded-md px-2.5 py-1.5 ${tone === "problem" ? "bg-del" : "bg-warn"}`}>
      <Text style={tw`text-xs leading-snug ${tone === "problem" ? "text-del-ink" : "text-warn-ink"}`}>{children}</Text>
    </View>
  );
}

/** A short status in a rounded tag: "problem" (red), "warn" (amber), "mute" (grey) or "silver". */
export function Pill({ children, tone = "mute" }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const t = s.pillTone[tone];
  return (
    <View style={[s.pill, t.box]}>
      <Text style={[s.pillText, t.text]}>{children}</Text>
    </View>
  );
}

/** A warning that stands out more than a Notice: amber, with a warning icon. `style` can place it, as a popover. */
export function Warning({ children, style }) {
  const { tw, colors } = useTw();
  return (
    <View
      accessibilityRole="alert"
      style={[tw`flex-row items-start gap-2 rounded-md border border-warn-ink bg-warn p-2.5`, style]}
    >
      <View style={tw`pt-0.5`}>
        <Icon name="warning" size={16} color={colors["warn-ink"]} />
      </View>
      <Text style={tw`flex-1 text-xs leading-snug text-warn-ink`}>{children}</Text>
    </View>
  );
}

/** A confirmation's text, split for a dialog: the question as its title, and what follows it as its message. */
function splitQuestion(children) {
  const text = [children].flat().join("").trim();
  const at = text.indexOf("? ");
  return at < 0 ? { title: text, message: "" } : { title: text.slice(0, at + 1), message: text.slice(at + 2) };
}

/**
 * What asks before something is deleted, discarded or replaced: a dialog with Cancel and the action, shown while it's
 * rendered (show it while the ask is pending, as before). On the phone it's the system's own alert; on the web, where an
 * artifact can't use the browser's, a dialog over the page.
 */
export function Confirm({ children, action = "Delete", onCancel, onConfirm }) {
  const { title, message } = splitQuestion(children);
  const Dialog = Platform.OS === "web" ? WebConfirm : NativeConfirm;
  return <Dialog title={title} message={message} action={action} onCancel={onCancel} onConfirm={onConfirm} />;
}

/** The system's alert, once, when it's first rendered; it calls whatever onCancel and onConfirm are by then. */
function NativeConfirm({ title, message, action, onCancel, onConfirm }) {
  const latest = useRef({ onCancel, onConfirm });
  latest.current = { onCancel, onConfirm };
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    Alert.alert(
      title,
      message || undefined,
      [
        { text: "Cancel", style: "cancel", onPress: () => latest.current.onCancel() },
        { text: action, style: "destructive", onPress: () => latest.current.onConfirm() },
      ],
      { cancelable: true, onDismiss: () => latest.current.onCancel() },
    );
    // shown once, as it's first rendered
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** The web's dialog: the question over its message, then Cancel and the action. */
function WebConfirm({ title, message, action, onCancel, onConfirm }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={s.confirmBackdrop}>
        <View accessibilityRole="alert" style={s.confirmCard}>
          <Text style={s.confirmTitle}>{title}</Text>
          {!!message && <Text style={s.confirmMessage}>{message}</Text>}
          <Row style={tw`mt-2 justify-end`}>
            <Button small title="Cancel" onPress={onCancel} />
            <Button small kind="danger" title={action} onPress={onConfirm} />
          </Row>
        </View>
      </View>
    </Modal>
  );
}

export function Row({ children, style }) {
  const { tw } = useTw();
  return <View style={[tw`flex-row flex-wrap items-center justify-between gap-2`, style]}>{children}</View>;
}

/** A real link (an <a> on the web, which opens in a new tab; on the phone, it opens in the browser), or with `onPress`, a link within the Leash Log. */
export function Link({ href, title, onPress, label }) {
  const { tw } = useTw();
  return (
    <Text
      accessibilityRole="link"
      accessibilityLabel={label}
      {...(href ? { href, hrefAttrs: { target: "_blank", rel: "noopener" } } : {})}
      // on the web the <a> does it; the phone has no <a>, so it opens the URL itself
      onPress={onPress ?? (Platform.OS === "web" ? undefined : () => Linking.openURL(href))}
      style={tw`py-1 text-xs font-semibold text-accent underline`}
    >
      {title}
    </Text>
  );
}
