import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { database } from "../data/supabase";
import { photoFiles } from "../data/photo-files";
import { useClub } from "../data/club-provider";
import type { Photo } from "../domain/photos";
import { Popup } from "./popup";
import { Icon } from "./ui";
import { colors } from "../theme";

function usePhoto(photo: Photo | null, full: boolean) {
  const owner = useClub().member?.id;
  const [state, setState] = useState<{
    key: string;
    url: string | null;
    error: boolean;
  }>({ key: "", url: null, error: false });
  const [attempt, setAttempt] = useState(0);
  const path = full ? photo?.path : photo?.previewPath;
  const photoId = photo?.id;
  const key = `${owner}:${photo?.id}:${path}:${full}:${attempt}`;
  useEffect(() => {
    let alive = true;
    if (!owner || !photoId) return;
    void (async () => {
      let url: string;
      if (path) {
        const result = await database()
          .storage.from("club-photos")
          .createSignedUrl(path, 60);
        if (result.error) throw result.error;
        url = result.data.signedUrl;
      } else {
        const file = await photoFiles.get(owner, photoId);
        if (!file) throw new Error("Photo unavailable.");
        url = `data:image/jpeg;base64,${full ? file.image : file.preview}`;
      }
      if (alive) setState({ key, url, error: false });
    })().catch(() => {
      if (alive) setState({ key, url: null, error: true });
    });
    return () => {
      alive = false;
    };
  }, [key, owner, photoId, path, full]);
  return {
    url: state.key === key ? state.url : null,
    error: state.key === key && state.error,
    fail: () => setState({ key, url: null, error: true }),
    retry: () => setAttempt((value) => value + 1),
  };
}
export function ChatPhoto({
  photo,
  onOpen,
  onLongPress,
  compact = false,
}: {
  photo: Photo;
  onOpen: (photo: Photo) => void;
  onLongPress?: () => void;
  compact?: boolean;
}) {
  const source = usePhoto(photo, false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={source.error ? "Retry photo" : "Open photo"}
      onPress={() => (source.error ? source.retry() : onOpen(photo))}
      onLongPress={onLongPress}
      delayLongPress={300}
      style={[
        styles.tile,
        compact
          ? { width: 72, height: 72 }
          : {
              width: 232,
              aspectRatio: Math.max(
                0.8,
                Math.min(1.6, photo.width / photo.height),
              ),
            },
      ]}
    >
      {source.url ? (
        <Image
          source={{ uri: source.url }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory"
          transition={0}
          onError={source.fail}
        />
      ) : source.error ? (
        <Icon name="image-outline" size={26} color={colors.muted} />
      ) : (
        <ActivityIndicator color={colors.olive} />
      )}
    </Pressable>
  );
}
export function PhotoViewer({
  photo,
  onClose,
}: {
  photo: Photo | null;
  onClose: () => void;
}) {
  const source = usePhoto(photo, true);
  const { width, height } = useWindowDimensions();
  return (
    <Popup visible={Boolean(photo)} transparent onRequestClose={onClose}>
      <SafeAreaView style={styles.viewer}>
        <View style={styles.viewerHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            onPress={onClose}
            style={styles.close}
          >
            <Icon name="close" size={28} color="#fff" />
          </Pressable>
        </View>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            flexGrow: 1,
            alignItems: "center",
            justifyContent: "center",
          }}
          minimumZoomScale={1}
          maximumZoomScale={4}
          centerContent
        >
          {source.url ? (
            <Image
              source={{ uri: source.url }}
              style={{ width, height: height - 150 }}
              contentFit="contain"
              cachePolicy="memory"
              onError={source.fail}
            />
          ) : source.error ? (
            <Pressable onPress={source.retry}>
              <Text style={{ color: "#fff", fontSize: 16 }}>
                Photo unavailable. Tap to retry.
              </Text>
            </Pressable>
          ) : (
            <ActivityIndicator color="#fff" />
          )}
        </ScrollView>
      </SafeAreaView>
    </Popup>
  );
}
const styles = StyleSheet.create({
  tile: {
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: colors.pale,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 3,
    maxWidth: "100%",
  },
  viewer: { flex: 1, backgroundColor: "#171b13" },
  viewerHeader: {
    flexDirection: "row",
    justifyContent: "flex-end",
    paddingHorizontal: 16,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
