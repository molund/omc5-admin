// Stands in for @expo/ui and expo-widgets when the widget's layout is run in Node: a component is its name, a modifier nothing.
const none = () => null;
export const Button = "Button",
  HStack = "HStack",
  Image = "Image",
  RoundedRectangle = "RoundedRectangle",
  Spacer = "Spacer",
  Text = "Text",
  VStack = "VStack";
export {
  none as accessibilityLabel,
  none as buttonBorderShape,
  none as buttonStyle,
  none as containerBackground,
  none as font,
  none as foregroundStyle,
  none as frame,
  none as lineLimit,
  none as minimumScaleFactor,
  none as tint,
};
export const createWidget = (name, layout, initialProps) => ({ name, layout, initialProps });
