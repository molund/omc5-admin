// The frame around the Leash Log on the phone: scrolling, clear of the notch and home bar, and lifted above the keyboard, with
// the slot for the rich text toolbar on top of the keyboard. A swipe from the left edge goes back a page (useBack in
// components/backContext.js): the page follows the finger, and goes when it's let go a third of the way across, or flicked.
// Each new page, or a step back, starts at the top. `top` stays pinned above the scrolling page (the GitHub sync bar), and `toTop`
// scrolls back to the top (the bar opening its panel there).
import { useMemo, useRef } from "react";
import { Animated, PanResponder, ScrollView, View, useWindowDimensions } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useTw } from "../theme/tw.js";
import { KeyboardBarHost } from "../components/KeyboardBar";
import { BackContext } from "../components/backContext.js";

const EDGE = 24; // how near the left edge a swipe starts

const looks = (tw) => ({
  // the pinned bar's room, in line with the page's sides
  top: tw`px-4 pt-1`,
});

export function Frame({ children, top }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const { width } = useWindowDimensions();
  const back = useRef(null);
  const x = useRef(new Animated.Value(0)).current;
  const wide = useRef(width);
  wide.current = width;
  const scroll = useRef(null);
  const offset = useRef(0); // how far the page is scrolled, for the keyboard bar's scroll
  const depth = useRef(0);
  const frame = useMemo(
    () => ({
      set: (f, d) => {
        back.current = f;
        if (d !== depth.current) scroll.current?.scrollTo({ y: 0, animated: false });
        depth.current = d;
      },
      toTop: () => scroll.current?.scrollTo({ y: 0, animated: true }),
    }),
    [],
  );
  const swipe = useMemo(() => {
    const settle = () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
    return PanResponder.create({
      // only a sideways drag that starts at the left edge, so taps, scrolling, selecting text and sliders are left alone.
      // Where it started is worked out from the touch, as g.x0 is still 0 until a responder is granted
      onMoveShouldSetPanResponderCapture: (e, g) =>
        !!back.current && e.nativeEvent.pageX - g.dx <= EDGE && g.dx > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(Math.max(0, g.dx)),
      onPanResponderRelease: (_, g) => {
        if (!back.current || (g.dx < wide.current / 3 && g.vx < 0.5)) return settle();
        Animated.timing(x, { toValue: wide.current, duration: 150, useNativeDriver: true }).start(() => {
          back.current?.();
          x.setValue(0);
        });
      },
      onPanResponderTerminate: settle,
    });
  }, []);
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <KeyboardBarHost scroll={scroll} offset={offset}>
        <SafeAreaView style={tw`flex-1 bg-bg`}>
          <BackContext.Provider value={frame}>
            {top ? <View style={s.top}>{top}</View> : null}
            <Animated.View style={[tw`flex-1`, { transform: [{ translateX: x }] }]} {...swipe.panHandlers}>
              <ScrollView
                ref={scroll}
                style={tw`flex-1`}
                contentContainerStyle={tw`px-4 pb-10`}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                delaysContentTouches={false}
                automaticallyAdjustKeyboardInsets
                scrollEventThrottle={16}
                onScroll={(e) => (offset.current = e.nativeEvent.contentOffset.y)}
              >
                {children}
              </ScrollView>
            </Animated.View>
          </BackContext.Provider>
        </SafeAreaView>
      </KeyboardBarHost>
    </SafeAreaProvider>
  );
}
