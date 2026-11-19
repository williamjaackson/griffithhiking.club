import { useRef, type PropsWithChildren } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Swipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
  FadeOut,
  LinearTransition,
  ReduceMotion,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { Icon } from "./ui";
import { colors } from "../theme";

const actionWidth = 64;
const rowTransition = LinearTransition.duration(180).reduceMotion(
  ReduceMotion.System,
);
const rowExit = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

function DeleteAction({
  translation,
  name,
  onDelete,
  disabled,
}: {
  translation: SharedValue<number>;
  name: string;
  onDelete: () => void;
  disabled: boolean;
}) {
  const movement = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.max(0, actionWidth + translation.value) }],
  }));
  return (
    <Animated.View style={[styles.action, movement]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Delete ${name}'s check-in`}
        onPress={onDelete}
        disabled={disabled}
        style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
      >
        <Icon name="trash-outline" size={22} color="#fff" />
      </Pressable>
    </Animated.View>
  );
}

export function SwipeCheckIn({
  children,
  name,
  onDelete,
  disabled,
  onSwipeStart,
}: PropsWithChildren<{
  name: string;
  onDelete: () => void;
  disabled: boolean;
  onSwipeStart: (row: SwipeableMethods) => void;
}>) {
  const row = useRef<SwipeableMethods>(null);
  return (
    <Animated.View layout={rowTransition} exiting={rowExit}>
      <Swipeable
        ref={row}
        enabled={!disabled}
        friction={1}
        overshootLeft={false}
        overshootRight
        overshootFriction={8}
        rightThreshold={28}
        onSwipeableOpenStartDrag={() => {
          if (row.current) onSwipeStart(row.current);
        }}
        renderRightActions={(_progress, translation) => (
          <DeleteAction
            translation={translation}
            name={name}
            onDelete={onDelete}
            disabled={disabled}
          />
        )}
      >
        <View
          accessible
          accessibilityLabel={`${name}, checked in`}
          accessibilityActions={
            disabled ? [] : [{ name: "delete", label: "Delete check-in" }]
          }
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "delete" && !disabled)
              onDelete();
          }}
          style={styles.row}
        >
          {children}
        </View>
      </Swipeable>
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  row: { backgroundColor: colors.paper },
  action: {
    width: actionWidth,
    justifyContent: "center",
    alignItems: "flex-end",
  },
  delete: {
    width: 48,
    minHeight: 46,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.danger,
  },
  pressed: { opacity: 0.7 },
});
