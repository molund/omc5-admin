// A post's own page on the site, as the preview shows it: its ?embed form (no header, the card flat, no analytics or view
// count; trackside/README.md in molund/omc5), with its comment box and all its controls. An iframe on the web;
// PostFrame.native.js is a web view on the phone.
import { useMemo } from "react";
import { View } from "react-native";

/**
 * The page's HTML is never a copy kept on this device: each load (opening, stepping to another post, a new `fresh`) asks
 * for it at an address of its own, `?embed&views=true&r=<time>`. Its images, CSS and JS keep their own addresses, so
 * they still come from the cache. GitHub Pages' own cache (its CDN, up to 10 minutes) goes by the address without the
 * query, and can't be skipped from here.
 * @param {{ url: string, fresh?: number, onLoad?: () => void, style?: object }} props The post's page (threadUrl in
 *   services/remark42.js), without a query; a new `fresh` (Refresh, a time) loads it again; onLoad is called each time
 *   the page has finished loading, or failed to.
 */
export function PostFrame({ url, fresh, onLoad, style }) {
  // when this page was asked for: new for each post and each Refresh
  const asked = useMemo(() => Date.now(), [url, fresh]);
  // views=true: the page shows its views, which readers don't see yet (src/lib/hearts.js in molund/omc5)
  const src = `${url}?embed&views=true&r=${asked}`;
  return (
    <View style={style}>
      <iframe
        src={src}
        title="The post on the site"
        onLoad={() => onLoad?.()}
        style={{ border: 0, width: "100%", height: "100%", display: "block" }}
      />
    </View>
  );
}
