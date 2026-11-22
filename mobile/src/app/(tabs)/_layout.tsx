import { visibleTab, settledTab } from "../../domain/tab-scroll";
import { useChats } from "../../data/chats";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useTabsWithTriggers } from "expo-router/ui";
import { ClubHeader, Icon } from "../../components/ui";
import { colors } from "../../theme";
import { tabPages } from "../../domain/tab-pages";

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const unread = useChats().channels.reduce(
    (total, chat) => total + chat.unread,
    0,
  );
  const { width: windowWidth } = useWindowDimensions();
  const [width, setWidth] = useState(windowWidth);
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastWidth = useRef(0);
  const offset = useRef(0);
  const target = useRef<number | null>(null);
  const [visibleIndex, setVisibleIndex] = useState(0);
  const { NavigationContent, state, descriptors, navigation } =
    useTabsWithTriggers({
      triggers: [
        { type: "internal", name: "home", href: "/" },
        { type: "internal", name: "membership", href: "/pass" },
        { type: "internal", name: "gallery", href: "/gallery" },
        { type: "internal", name: "chats", href: "/chats" },
      ],
      activityEnabled: false,
      backBehavior: "history",
    });
  const { pages, activeIndex } = tabPages(state, descriptors);

  useEffect(() => {
    // Placeholder descriptors render nothing until their route is loaded.
    // Preload without focusing it so the pass and QR are ready during a drag.
    for (const name of state.routeNames) {
      if (!state.routes.some((route) => route.name === name)) {
        navigation.preload(name);
      }
    }
  }, [navigation, state.routeNames, state.routes]);

  // Route changes (tab taps, the logo, or deep links) move the same native pager.
  useEffect(() => {
    const resized = lastWidth.current !== width;
    const x = activeIndex * width;
    if (
      resized ||
      (target.current !== activeIndex && Math.abs(offset.current - x) > 1)
    ) {
      target.current = activeIndex;
      pager.current?.scrollTo({ x, animated: !resized });
      if (resized) setVisibleIndex(activeIndex);
    }
    lastWidth.current = width;
  }, [activeIndex, width]);

  const settle = (x: number) => {
    const index = settledTab(x, width, pages.length, target.current);
    if (index === null) return;
    offset.current = x;
    target.current = null;
    if (index !== activeIndex) navigation.jumpTo(pages[index].name);
  };
  return (
    <NavigationContent>
      <View style={styles.layout}>
        <SafeAreaView edges={["top", "left", "right"]}>
          <View style={styles.header}>
            <ClubHeader />
          </View>
        </SafeAreaView>
        <ScrollView
          ref={pager}
          style={styles.pager}
          horizontal
          pagingEnabled
          keyboardShouldPersistTaps="handled"
          directionalLockEnabled
          bounces={false}
          showsHorizontalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
          scrollEventThrottle={16}
          onScroll={({ nativeEvent }) => {
            offset.current = nativeEvent.contentOffset.x;
            setVisibleIndex(visibleTab(offset.current, width, pages.length));
          }}
          onScrollBeginDrag={() => {
            target.current = null;
          }}
          onScrollEndDrag={({ nativeEvent }) =>
            settle(nativeEvent.contentOffset.x)
          }
          onMomentumScrollEnd={({ nativeEvent }) =>
            settle(nativeEvent.contentOffset.x)
          }
          contentContainerStyle={styles.pages}
        >
          {pages.map((route, index) => (
            <View
              key={route.name}
              style={{ width, height: "100%" }}
              accessibilityElementsHidden={visibleIndex !== index}
              importantForAccessibility={
                visibleIndex === index ? "auto" : "no-hide-descendants"
              }
            >
              {route.descriptor.render()}
            </View>
          ))}
        </ScrollView>
        <View
          style={[
            styles.tabs,
            {
              paddingBottom: Math.max(insets.bottom, 8),
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
        >
          {pages.map((route, index) => {
            const focused = visibleIndex === index;
            const home = route.name === "index";
            const chat = route.name === "chats";
            const gallery = route.name === "gallery";
            const label = home
              ? "Home"
              : chat
                ? "Chats"
                : gallery
                  ? "Gallery"
                  : "Membership";
            const color = focused ? colors.forest : colors.muted;
            return (
              <Pressable
                key={route.name}
                accessibilityRole="tab"
                accessibilityLabel={
                  chat && unread > 0
                    ? `Chats, ${unread} unread messages`
                    : label
                }
                accessibilityState={{ selected: focused }}
                onPress={() => {
                  target.current = index;
                  pager.current?.scrollTo({ x: index * width, animated: true });
                  navigation.jumpTo(route.name);
                }}
                style={styles.tab}
              >
                <Icon
                  name={
                    home
                      ? focused
                        ? "home"
                        : "home-outline"
                      : chat
                        ? focused
                          ? "chatbubbles"
                          : "chatbubbles-outline"
                        : gallery
                          ? focused
                            ? "images"
                            : "images-outline"
                          : focused
                            ? "card"
                            : "card-outline"
                  }
                  size={26}
                  color={color}
                />
                {chat && unread > 0 && (
                  <View
                    style={{
                      position: "absolute",
                      top: 0,
                      left: "56%",
                      backgroundColor: colors.olive,
                      borderRadius: 10,
                      paddingHorizontal: 5,
                      minWidth: 18,
                      alignItems: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: colors.card,
                        fontSize: 10,
                        lineHeight: 18,
                        fontWeight: "700",
                      }}
                    >
                      {unread > 99 ? "99+" : unread}
                    </Text>
                  </View>
                )}
                <Text style={[styles.label, { color }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </NavigationContent>
  );
}

const styles = StyleSheet.create({
  layout: { flex: 1, backgroundColor: colors.paper },
  header: { width: "100%", maxWidth: 600, alignSelf: "center" },
  pager: { flex: 1 },
  pages: { height: "100%" },
  tabs: {
    flexDirection: "row",
    paddingTop: 6,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tab: {
    flex: 1,
    minHeight: 58,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  label: { fontSize: 11, fontWeight: "600" },
});
