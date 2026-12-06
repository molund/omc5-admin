// React Native for the web build: react-native-web, with text that follows the iPhone's Text Size setting the way the phone
// app's does. scripts/build.mjs points "react-native" here. On an iPhone the page's root font is the system body size
// (web/index.html), 17px at the default setting; text is scaled by that over 17, as React Native scales it on the phone.
// Elsewhere, and in browsers that don't have the system font, it stays as written.
import { forwardRef } from "react";
import { PixelRatio as WebPixelRatio, StyleSheet, Text as WebText, TextInput as WebTextInput } from "react-native-web";

export * from "react-native-web";

// the iPhone's body size at the default Text Size setting
const BODY = 17;

let scale = null;
const fontScale = () => {
  if (scale == null) {
    const iphone =
      typeof CSS !== "undefined" && CSS.supports("(font: -apple-system-body) and (-webkit-touch-callout: none)");
    const root = iphone ? parseFloat(getComputedStyle(document.documentElement).fontSize) : BODY;
    scale = root > 0 ? root / BODY : 1;
  }
  return scale;
};

/** The style with its font size and line height grown by the text scale, up to `max` times (React Native's maxFontSizeMultiplier). */
function scaled(style, max) {
  const k = max >= 1 ? Math.min(fontScale(), max) : fontScale();
  if (k === 1 || !style) return style;
  const flat = StyleSheet.flatten(style);
  const grown = {};
  if (typeof flat.fontSize === "number") grown.fontSize = flat.fontSize * k;
  if (typeof flat.lineHeight === "number") grown.lineHeight = flat.lineHeight * k;
  return Object.keys(grown).length ? [style, grown] : style;
}

const scaling = (Base, name) => {
  const C = forwardRef(({ style, allowFontScaling = true, maxFontSizeMultiplier, ...props }, ref) => (
    <Base ref={ref} style={allowFontScaling ? scaled(style, maxFontSizeMultiplier) : style} {...props} />
  ));
  C.displayName = name;
  return C;
};

export const Text = scaling(WebText, "Text");
export const TextInput = scaling(WebTextInput, "TextInput");

export const PixelRatio = {
  get: () => WebPixelRatio.get(),
  getFontScale: fontScale,
  getPixelSizeForLayoutSize: (size) => WebPixelRatio.getPixelSizeForLayoutSize(size),
  roundToNearestPixel: (size) => WebPixelRatio.roundToNearestPixel(size),
};
