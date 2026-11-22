import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Animated,
  Easing,
  Modal,
  Platform,
  type ModalProps,
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";

// Keep the last open render through dismissal. Clearing a selected member or
// message must not empty its menu while that menu is still on screen.
export function Popup({
  visible = false,
  children,
  onDismiss,
  ...props
}: Omit<ModalProps, "animationType">) {
  const [snapshot, setSnapshot] = useState<{
    mounted: boolean;
    content: ReactNode;
  }>({ mounted: visible, content: children });
  const [opacity] = useState(() => new Animated.Value(0));
  // Derive the retained open render from props before committing this frame.
  if (visible && (!snapshot.mounted || snapshot.content !== children)) {
    setSnapshot({ mounted: true, content: children });
  }
  const mounted = snapshot.mounted;
  const wasMounted = useRef(false);
  const dismissed = useRef(true);
  const latestDismiss = useRef(onDismiss);
  const reducedMotion = useReducedMotion();
  useLayoutEffect(() => {
    if (visible) {
      dismissed.current = false;
    }
    latestDismiss.current = onDismiss;
  }, [visible, children, onDismiss]);
  useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: reducedMotion ? 0 : visible ? 130 : 90,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !visible)
        setSnapshot((previous) => ({ ...previous, mounted: false }));
    });
    return () => animation.stop();
  }, [visible, opacity, reducedMotion]);
  const notifyDismiss = useCallback(() => {
    if (!dismissed.current) {
      dismissed.current = true;
      latestDismiss.current?.();
    }
  }, []);
  useEffect(() => {
    if (wasMounted.current && !mounted && Platform.OS !== "ios")
      notifyDismiss();
    wasMounted.current = mounted;
  }, [mounted, notifyDismiss]);
  return (
    <Modal
      {...props}
      visible={visible || mounted}
      animationType="none"
      onDismiss={notifyDismiss}
    >
      <Animated.View
        style={{ flex: 1, opacity }}
        pointerEvents={visible ? "auto" : "none"}
      >
        {visible ? children : snapshot.content}
      </Animated.View>
    </Modal>
  );
}
