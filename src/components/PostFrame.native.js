// A post's own page on the site, as the preview shows it: its ?embed form (no header, the card flat, no analytics or view
// count; trackside/README.md in molund/omc5), with its comment box and all its controls. A web view on the phone;
// PostFrame.web.js is an iframe on the web.
import { useMemo } from "react";
import { Linking } from "react-native";
import { WebView } from "react-native-webview";

// what stays in the frame as the whole page: the comment server (its sign-in pages) and GitHub's sign-in, which Remark42
// sends a commenter to (Google refuses to sign in inside an app's web view)
const STAYS = ["https://comments.olund.ca/", "https://github.com/"];

/**
 * The page's HTML is never a copy kept on this device: each load (opening, stepping to another post, a new `fresh`) asks
 * for it at an address of its own, `?embed&r=<time>`. Its images, CSS and JS keep their own addresses, so they still come
 * from the cache. GitHub Pages' own cache (its CDN, up to 10 minutes) goes by the address without the query, and can't be
 * skipped from here.
 * @param {{ url: string, fresh?: number, onLoad?: () => void, style?: object }} props The post's page (threadUrl in
 *   services/remark42.js), without a query; a new `fresh` (Refresh, a time) loads it again; onLoad is called each time
 *   the page has finished loading, or failed to.
 */
export function PostFrame({ url, fresh, onLoad, style }) {
  // when this page was asked for: new for each post and each Refresh
  const asked = useMemo(() => Date.now(), [url, fresh]);
  const src = `${url}?embed&r=${asked}`;
  return (
    <WebView
      // and the page alone (not what it loads) asked for past the web view's own cache too
      source={{ uri: src, headers: { "Cache-Control": "no-cache" } }}
      style={style}
      // the page has loaded, or failed to: either way, it's done
      onLoadEnd={() => onLoad?.()}
      // the sign-in kept between visits, as in a browser
      sharedCookiesEnabled
      // the post's page, what it loads in frames (the comment box), and the sign-in stay here; any other page the post
      // links to opens in the browser
      onShouldStartLoadWithRequest={(req) => {
        if (req.isTopFrame === false || req.url.startsWith(url) || STAYS.some((s) => req.url.startsWith(s)))
          return true;
        Linking.openURL(req.url);
        return false;
      }}
    />
  );
}
