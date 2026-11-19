import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { galleryUrl } from "../data/gallery";
import { useClub } from "../data/club-provider";
import { colors } from "../theme";
import { Icon } from "./ui";
export function GalleryImage({
  path,
  full = false,
  revision = 0,
}: {
  path: string;
  full?: boolean;
  revision?: number;
}) {
  const [attempt, setAttempt] = useState(0);
  const owner = useClub().member?.id,
    key = `${owner}:${path}:${revision}:${attempt}`;
  const [source, setSource] = useState<{
    key: string;
    url: string | null;
    failed: boolean;
  }>({ key: "", url: null, failed: false });
  useEffect(() => {
    const controller = new AbortController();
    void galleryUrl(path, controller.signal)
      .then((url) => {
        if (!controller.signal.aborted) setSource({ key, url, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setSource({ key, url: null, failed: true });
      });
    return () => controller.abort();
  }, [key, path]);
  const current = source.key === key;
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { alignItems: "center", justifyContent: "center" },
      ]}
    >
      {current && source.url ? (
        <Image
          source={{ uri: source.url }}
          style={StyleSheet.absoluteFill}
          contentFit={full ? "contain" : "cover"}
          cachePolicy="memory"
          transition={0}
          onError={() => setSource({ key, url: null, failed: true })}
        />
      ) : current && source.failed ? (
        <Pressable
          accessibilityLabel="Retry photo"
          onPress={() => setAttempt((value) => value + 1)}
          style={{ padding: 20 }}
        >
          <Icon name="reload-outline" size={26} color={colors.muted} />
        </Pressable>
      ) : (
        <ActivityIndicator color={colors.olive} />
      )}
    </View>
  );
}
