import { router } from "expo-router";

export function closeProfile() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}
