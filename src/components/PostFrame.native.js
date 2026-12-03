// A post's own page on the site, as the preview shows it: its ?embed form (no header, the card flat, no analytics or view
// count; trackside/README.md in molund/omc5), with its comment box and all its controls. A web view on the phone;
// PostFrame.web.js is an iframe on the web.
import { Linking } from "react-native";
import { WebView } from "react-native-webview";

// what stays in the frame as the whole page: the comment server (its sign-in pages) and GitHub's sign-in, which Remark42
// sends a commenter to (Google refuses to sign in inside an app's web view)
const STAYS = ["https://comments.olund.ca/", "https://github.com/"];

/**
 * @param {{ url: string, fresh?: number, style?: object }} props The post's page (threadUrl in services/remark42.js),
 *   without a query; a new `fresh` (Refresh, a time) loads it again from the site, past any cached copy.
 */
export function PostFrame({ url, fresh, style }) {
  const src = `${url}?embed${fresh ? `&r=${fresh}` : ""}`;
  return (
    <WebView
      source={{ uri: src }}
      style={style}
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
