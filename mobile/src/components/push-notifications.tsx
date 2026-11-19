import { refreshGallery } from "../data/gallery-refresh";
import { useEffect, useState } from "react";
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { router, usePathname, useRootNavigationState } from "expo-router";
import * as Notifications from "expo-notifications";
import { openChat } from "../data/chats";
import { useClub } from "../data/club-provider";
import {
  pushConfigured,
  registerPush,
  setPushContext,
  pushEnabled,
  disablePush,
} from "../data/push-notifications";
import { notificationTarget } from "../domain/notifications";
import { useAction, ErrorText } from "./forms";
import { Icon, Section } from "./ui";
import { colors } from "../theme";
export function PushNotifications() {
  const { member, session, onboardingComplete, loading } = useClub();
  const pathname = usePathname(),
    navigation = useRootNavigationState();
  const memberId =
    !loading && onboardingComplete && session?.user.id === member?.id
      ? (member?.id ?? null)
      : null;
  const admin = Boolean(member?.isOfficer);
  useEffect(() => {
    setPushContext(memberId, pathname);
  }, [memberId, pathname]);
  useEffect(() => {
    if (Platform.OS === "web" || !memberId) return;
    void registerPush().catch(() => {});
    const state = AppState.addEventListener("change", (value) => {
      if (value === "active") {
        void registerPush().catch(() => {});
      }
    });
    const received = Notifications.addNotificationReceivedListener(
      (notification) => {
        const data = notification.request.content.data ?? {};
        if (
          data.memberId === memberId &&
          (data.kind === "gallery_photos" ||
            data.kind === "gallery_contribution_reminder") &&
          typeof data.eventId === "string"
        )
          refreshGallery(data.eventId);
      },
    );
    const tokens = Notifications.addPushTokenListener(() => {
      void registerPush().catch(() => {});
    });
    return () => {
      state.remove();
      tokens.remove();
      received.remove();
    };
  }, [memberId]);
  useEffect(() => {
    if (Platform.OS === "web" || !memberId || !navigation?.key) return;
    const open = (response: Notifications.NotificationResponse) => {
      const target = notificationTarget(
        response.notification.request.content.data ?? {},
        memberId,
        admin,
      );
      Notifications.clearLastNotificationResponse();
      if (target?.pathname === "/chat/[id]") openChat(target.params.id);
      else if (target) router.push(target);
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last);
    const responses =
      Notifications.addNotificationResponseReceivedListener(open);
    return () => responses.remove();
  }, [memberId, admin, navigation?.key]);
  return null;
}
export function NotificationSetting({ disabled }: { disabled: boolean }) {
  const [enabled, setEnabled] = useState(false);
  const action = useAction();
  useEffect(() => {
    void pushEnabled().then(setEnabled);
    const state = AppState.addEventListener("change", (value) => {
      if (value === "active") void pushEnabled().then(setEnabled);
    });
    return () => state.remove();
  }, []);
  if (!pushConfigured()) return null;
  return (
    <Section>
      <View style={styles.row}>
        <Icon name="notifications-outline" size={21} color={colors.forest} />
        <Text style={styles.text}>Notifications</Text>
        <Switch
          accessibilityLabel="Notifications"
          value={enabled}
          disabled={disabled || action.busy}
          trackColor={{ true: colors.olive }}
          onValueChange={(value) =>
            void action.run(async () => {
              if (value) setEnabled(await registerPush(true));
              else {
                await disablePush();
                setEnabled(false);
              }
            })
          }
        />
      </View>
      <ErrorText message={action.error} />
      {action.error && (
        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openSettings()}
          style={styles.settings}
        >
          <Text style={{ color: colors.olive }}>Open phone settings</Text>
        </Pressable>
      )}
    </Section>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  text: { flex: 1, color: colors.forest, fontSize: 16 },
  settings: { minHeight: 44, justifyContent: "center" },
});
