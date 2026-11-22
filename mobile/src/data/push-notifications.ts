import { notificationIsCurrentScreen } from "../domain/notifications";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as Notifications from "expo-notifications";
import { AndroidImportance, IosAuthorizationStatus } from "expo-notifications";
import { database } from "./supabase";
import { secureCache } from "./secure-cache";
let owner: string | null = null;
let path = "";
let generation = 0;
const seen = new Set<string>();
let pending: Promise<unknown> = Promise.resolve();
function serial<T>(action: () => Promise<T>): Promise<T> {
  const result = pending.then(action, action);
  pending = result.catch(() => {});
  return result;
}
export function pushConfigured() {
  return (
    Platform.OS !== "web" &&
    Constants.expoConfig?.extra?.pushEnabled?.[Platform.OS] === true
  );
}
export function setPushContext(memberId: string | null, pathname: string) {
  if (owner !== memberId) {
    generation++;
    seen.clear();
  }
  owner = memberId;
  path = pathname;
  if (owner && Platform.OS !== "web")
    void dismissCurrentNotifications(owner, pathname);
}
async function dismissCurrentNotifications(memberId: string, pathname: string) {
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    for (const notification of presented) {
      if (owner !== memberId || path !== pathname) return;
      if (
        notificationIsCurrentScreen(
          notification.request.content.data ?? {},
          memberId,
          pathname,
        )
      )
        await Notifications.dismissNotificationAsync(
          notification.request.identifier,
        );
    }
  } catch {
    /* A notification tray failure must not block navigation. */
  }
}
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification.request.content.data ?? {};
    const id = String(data.notificationId ?? notification.request.identifier);
    const visible = Boolean(
      owner &&
      data.memberId === owner &&
      !seen.has(id) &&
      !notificationIsCurrentScreen(data, owner, path),
    );
    seen.add(id);
    if (seen.size > 200) seen.delete(seen.values().next().value!);
    return {
      shouldShowBanner: visible,
      shouldShowList: visible,
      shouldPlaySound: visible && !String(data.kind).startsWith("gallery_"),
      shouldSetBadge: false,
    };
  },
});
async function installationId() {
  let id = await secureCache.getItem("ghc.push-installation");
  if (!id) {
    id = Crypto.randomUUID();
    await secureCache.setItem("ghc.push-installation", id);
  }
  return id;
}
async function unregisterDevice(expectedOwner: string | null) {
  const id = await secureCache.getItem("ghc.push-installation");
  const {
    data: { session },
  } = await database().auth.getSession();
  if (id && expectedOwner && session?.user.id === expectedOwner) {
    const { error } = await database().rpc("unregister_push_device", {
      device_id: id,
    });
    if (error) throw error;
  }
  await secureCache.removeItem("ghc.push-registered-owner");
  if (Platform.OS !== "web") await Notifications.dismissAllNotificationsAsync();
}
export function unregisterPush() {
  const expectedOwner = owner;
  generation++;
  return serial(() => unregisterDevice(expectedOwner));
}
export function registerPush(requestPermission = false) {
  if (owner && Platform.OS !== "web")
    void dismissCurrentNotifications(owner, path);
  const expectedOwner = owner,
    currentGeneration = generation;
  return serial(() =>
    registerNow(requestPermission, expectedOwner, currentGeneration),
  );
}
async function registerNow(
  requestPermission: boolean,
  expectedOwner: string | null,
  currentGeneration: number,
) {
  if (!pushConfigured() || !expectedOwner) return false;
  const current = () =>
    owner === expectedOwner && generation === currentGeneration;
  if (!current()) return false;
  if (
    !requestPermission &&
    (await secureCache.getItem("ghc.push-disabled")) === "true"
  )
    return false;
  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) {
    if (requestPermission)
      throw new Error("Notifications are not configured for this build yet.");
    return false;
  }
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("gallery", {
      name: "Event photos",
      importance: AndroidImportance.DEFAULT,
      sound: null,
    });
    await Notifications.setNotificationChannelAsync("chats", {
      name: "Chats",
      importance: AndroidImportance.HIGH,
      sound: "default",
    });
    await Notifications.setNotificationChannelAsync("events", {
      name: "Club events",
      importance: AndroidImportance.HIGH,
    });
  }
  let permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted && requestPermission && permissions.canAskAgain)
    permissions = await Notifications.requestPermissionsAsync();
  if (!current()) return false;
  if (
    !permissions.granted &&
    permissions.ios?.status !== IosAuthorizationStatus.PROVISIONAL
  ) {
    await unregisterDevice(expectedOwner);
    if (requestPermission)
      throw new Error(
        "Allow notifications for Griffith Hiking Club in your phone settings.",
      );
    return false;
  }
  const {
    data: { session },
  } = await database().auth.getSession();
  if (!current() || session?.user.id !== expectedOwner) return false;
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  const id = await installationId();
  if (!current()) return false;
  const { error } = await database().rpc("register_push_device", {
    device_id: id,
    push_token: token.data,
    device_platform: Platform.OS,
  });
  if (error) throw error;
  if (!current()) {
    return false;
  }
  await secureCache.setItem("ghc.push-registered-owner", expectedOwner);
  await secureCache.removeItem("ghc.push-disabled");
  return true;
}
export async function disablePush() {
  await secureCache.setItem("ghc.push-disabled", "true");
  try {
    await unregisterPush();
  } catch (error) {
    await secureCache.removeItem("ghc.push-disabled");
    throw error;
  }
}
export async function pushEnabled() {
  if (
    Platform.OS === "web" ||
    (await secureCache.getItem("ghc.push-disabled")) === "true"
  )
    return false;
  if (
    !owner ||
    (await secureCache.getItem("ghc.push-registered-owner")) !== owner
  )
    return false;
  const permission = await Notifications.getPermissionsAsync();
  return (
    permission.granted ||
    permission.ios?.status === IosAuthorizationStatus.PROVISIONAL
  );
}
