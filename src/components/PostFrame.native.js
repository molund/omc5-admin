// A post's own page on the site, as the preview shows it: its ?embed form (no header, the card flat, no analytics or view
// count; trackside/README.md in molund/omc5), with its comment box and all its controls. A web view on the phone;
// PostFrame.web.js is an iframe on the web.
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, Linking } from "react-native";
import { WebView } from "react-native-webview";

// what stays in the frame as the whole page: the comment server (its sign-in pages) and GitHub's sign-in, which Remark42
// sends a commenter to
const STAYS = ["https://comments.olund.ca/", "https://github.com/"];
// Remark42 signs in in a popup, which a web view doesn't have, so the sign-in takes the frame's place. It ends on the
// comment box's own page with ?selfClose, which would close the popup: here, the sign-in is done (its cookie is in this
// web view), so the post comes back, signed in
const SIGNED_IN = /^https:\/\/comments\.olund\.ca\/web\/[^?]*\?selfClose/;
// Google refuses to sign in inside an app's web view, and in the browser the sign-in can't come back here
const GOOGLE = "https://accounts.google.com/";
// the page drawn smaller than on the site (about 120% text where the phone's text size makes it 135%), the comment box
// with it: the page's viewport scale, set as it loads (its own viewport tag is device-width at 1)
const SCALE = 0.89;
const SCALED = `document.addEventListener("DOMContentLoaded", () => {
  // only on the post's page (its ?embed, which marks <html> before this), not on a sign-in's
  if (!document.documentElement.classList.contains("embedded")) return;
  const m = document.querySelector('meta[name="viewport"]');
  if (m) m.content = "width=device-width, initial-scale=${SCALE}, minimum-scale=${SCALE}, maximum-scale=${SCALE}";
});
true;`;
// back in the app, the page is asked to answer: a live one does at once, one whose process iOS ended doesn't (iOS doesn't
// always say it ended it), so with no answer this long, it loads again
const ALIVE_WAIT = 2000;
const PING = `window.ReactNativeWebView.postMessage("alive"); true;`;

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
  // when the post came back after a sign-in (SIGNED_IN)
  const [back, setBack] = useState(0);
  // when iOS ended the web view's page while the app was away (it then comes back white)
  const [ended, setEnded] = useState(0);
  // when this page was asked for: new for each post, each Refresh, each sign-in and each time iOS ended it
  const asked = useMemo(() => Date.now(), [url, fresh, back, ended]);
  const view = useRef(null);
  // waiting for the page's answer: the timer that loads it again
  const waiting = useRef(null);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" || waiting.current) return;
      waiting.current = setTimeout(() => {
        waiting.current = null;
        setEnded(Date.now());
      }, ALIVE_WAIT);
      view.current?.injectJavaScript(PING);
    });
    return () => {
      sub.remove();
      clearTimeout(waiting.current);
    };
  }, []);
  // views=true: the page shows its views, which readers don't see yet (src/lib/hearts.js in molund/omc5)
  const src = `${url}?embed&views=true&r=${asked}`;
  return (
    <WebView
      ref={view}
      // and the page alone (not what it loads) asked for past the web view's own cache too
      source={{ uri: src, headers: { "Cache-Control": "no-cache" } }}
      style={style}
      injectedJavaScriptBeforeContentLoaded={SCALED}
      // the page has loaded, or failed to: either way, it's done
      onLoadEnd={() => onLoad?.()}
      // iOS ended the page's process (often in the background, to free memory): the page again, at a new address
      onContentProcessDidTerminate={() => setEnded(Date.now())}
      // the page's answer when asked (PING): it's alive
      onMessage={(e) => {
        if (e.nativeEvent.data !== "alive") return;
        clearTimeout(waiting.current);
        waiting.current = null;
      }}
      // the sign-in kept between visits, as in a browser
      sharedCookiesEnabled
      // the post's page, what it loads in frames (the comment box), and the sign-in stay here; any other page the post
      // links to opens in the browser
      onShouldStartLoadWithRequest={(req) => {
        if (req.isTopFrame === false) return true;
        if (SIGNED_IN.test(req.url)) {
          setBack(Date.now());
          return false;
        }
        if (req.url.startsWith(GOOGLE)) {
          Alert.alert(
            "Google sign-in doesn't work here",
            "Google won't sign in inside an app. Sign in with GitHub or email instead, or use Open on the site to comment in the browser.",
          );
          return false;
        }
        if (req.url.startsWith(url) || STAYS.some((s) => req.url.startsWith(s))) return true;
        Linking.openURL(req.url);
        return false;
      }}
    />
  );
}
