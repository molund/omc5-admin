// A post's own page on the site, as the preview shows it: its ?embed form (no header, the card flat, no analytics or view
// count; trackside/README.md in molund/omc5), with its comment box and all its controls. An iframe on the web;
// PostFrame.native.js is a web view on the phone.
import { View } from "react-native";

/**
 * @param {{ url: string, fresh?: number, style?: object }} props The post's page (threadUrl in services/remark42.js),
 *   without a query; a new `fresh` (Refresh, a time) loads it again from the site, past any cached copy.
 */
export function PostFrame({ url, fresh, style }) {
  const src = `${url}?embed${fresh ? `&r=${fresh}` : ""}`;
  return (
    <View style={style}>
      <iframe
        src={src}
        title="The post on the site"
        style={{ border: 0, width: "100%", height: "100%", display: "block" }}
      />
    </View>
  );
}
