import { type PropsWithChildren } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { selectionAsync } from "expo-haptics";
import { Icon } from "./ui";
import { colors } from "../theme";

function feedback() {
  void selectionAsync().catch(() => {});
}
export function SwipeReply({
  children,
  enabled,
  own,
  onReply,
}: PropsWithChildren<{
  enabled: boolean;
  own: boolean;
  onReply: () => void;
}>) {
  const offset = useSharedValue(0);
  const distance = useSharedValue(0);
  const sign = own ? -1 : 1;
  const notified = useSharedValue(false);
  const gesture = Gesture.Pan()
    .enabled(enabled)
    .activeOffsetX(sign * 12)
    .failOffsetX(-sign * 8)
    .failOffsetY([-10, 10])
    .onStart(() => {
      notified.value = false;
    })
    .onUpdate((event) => {
      distance.value = Math.max(0, event.translationX * sign);
      // Follow the finger, then gently resist instead of hitting a hard stop.
      offset.value =
        sign *
        (distance.value <= 54
          ? distance.value
          : 54 + (distance.value - 54) * 0.22);
      if (distance.value >= 54 && !notified.value) {
        notified.value = true;
        runOnJS(feedback)();
      }
    })
    .onEnd(() => {
      if (distance.value >= 54) runOnJS(onReply)();
    })
    .onFinalize(() => {
      distance.value = 0;
      offset.value = withTiming(0, {
        duration: 140,
        easing: Easing.out(Easing.cubic),
      });
    });
  const movement = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));
  const indicator = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.abs(offset.value) / 40),
    transform: [
      { scale: 0.7 + Math.min(1, Math.abs(offset.value) / 54) * 0.3 },
    ],
  }));
  return (
    <View>
      <Animated.View
        pointerEvents="none"
        style={[styles.indicator, own ? { right: 8 } : { left: 8 }, indicator]}
      >
        <View style={styles.circle}>
          <Icon
            name={own ? "arrow-undo" : "arrow-redo"}
            size={19}
            color={colors.olive}
          />
        </View>
      </Animated.View>
      <GestureDetector gesture={gesture}>
        <Animated.View style={movement}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}
const styles = StyleSheet.create({
  indicator: {
    position: "absolute",
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  circle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.pale,
    justifyContent: "center",
    alignItems: "center",
  },
});
