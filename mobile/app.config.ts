import type { ExpoConfig, ConfigContext } from "expo/config";
export default ({ config }: ConfigContext): ExpoConfig => {
  const iosPush = process.env.GHC_IOS_PUSH_ENABLED === "1";
  const androidPush = Boolean(process.env.GOOGLE_SERVICES_JSON);
  return {
    ...config,
    name: config.name ?? "Griffith Hiking Club",
    slug: config.slug ?? "griffith-hiking-club",
    extra: {
      ...config.extra,
      pushEnabled: { ios: iosPush, android: androidPush },
    },
    android: {
      ...config.android,
      ...(androidPush
        ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
        : {}),
    },
    plugins: (config.plugins ?? []).map((plugin) =>
      Array.isArray(plugin) && plugin[0] === "expo-notifications"
        ? [
            "expo-notifications",
            { ...plugin[1], enableRemoteNotifications: iosPush },
          ]
        : plugin,
    ),
  };
};
