// Stands in for @expo/ui and expo-widgets when the widget's layout is run in Node: a component is its name, a modifier nothing, but for the outline, colour and padding.
const none = () => null;
export const Button = "Button",
  Chart = "Chart",
  HStack = "HStack",
  Image = "Image",
  RoundedRectangle = "RoundedRectangle",
  Spacer = "Spacer",
  Text = "Text",
  VStack = "VStack",
  ZStack = "ZStack";
export {
  none as accessibilityLabel,
  none as background,
  none as buttonStyle,
  none as clipShape,
  none as containerBackground,
  none as contentShape,
  none as font,
  none as frame,
  none as lineLimit,
  none as minimumScaleFactor,
  none as multilineTextAlignment,
  none as opacity,
  none as resizable,
  none as widgetAccentedRenderingMode,
};
export const foregroundStyle = (color) => `ink ${color}`;
export const strokeBorder = ({ content }) => `outline ${content}`;
export const createWidget = (name, layout, initialProps) => ({ name, layout, initialProps });
export const padding = (sides) => `padding ${JSON.stringify(sides)}`;
export const shapes = { rectangle: none };
