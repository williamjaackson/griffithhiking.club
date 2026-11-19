import { useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Popup } from "./popup";
import { Icon } from "./ui";
import { GalleryImage } from "./gallery-image";
import { MemberAvatar } from "./member-avatar";
import { openMemberProfile } from "./member-profile-link";
import type { GalleryPhoto } from "../domain/gallery";
export function GalleryViewer({
  photos,
  initialIndex,
  onClose,
  onOptions,
  onSave,
  children,
}: {
  photos: GalleryPhoto[];
  initialIndex: number;
  onClose: () => void;
  onOptions: (p: GalleryPhoto) => void;
  onSave: (p: GalleryPhoto) => void;
  children?: React.ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(initialIndex);
  const list = useRef<FlatList<GalleryPhoto>>(null),
    photo = photos[Math.min(index, photos.length - 1)];
  return (
    <Popup visible transparent onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.nav}>
          <Pressable
            style={styles.icon}
            accessibilityLabel="Close photo"
            onPress={onClose}
          >
            <Icon name="close" size={26} color="#fff" />
          </Pressable>
          <Text style={styles.counter}>
            {index + 1} / {photos.length}
          </Text>
          <Pressable
            style={styles.icon}
            accessibilityLabel="Photo options"
            onPress={() => {
              onOptions(photo);
            }}
          >
            <Icon name="ellipsis-horizontal" size={25} color="#fff" />
          </Pressable>
        </View>
        <FlatList
          ref={list}
          style={{ flex: 1 }}
          data={photos}
          horizontal
          pagingEnabled
          initialScrollIndex={initialIndex}
          getItemLayout={(_, i) => ({
            length: width,
            offset: i * width,
            index: i,
          })}
          keyExtractor={(p) => p.id}
          showsHorizontalScrollIndicator={false}
          initialNumToRender={1}
          windowSize={3}
          onMomentumScrollEnd={(e) =>
            setIndex(
              Math.max(
                0,
                Math.min(
                  photos.length - 1,
                  Math.round(e.nativeEvent.contentOffset.x / width),
                ),
              ),
            )
          }
          renderItem={({ item, item: { id }, index: row }) => (
            <ScrollView
              style={{ width }}
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: "center",
                alignItems: "center",
              }}
              minimumZoomScale={1}
              maximumZoomScale={4}
              centerContent
            >
              <View style={{ width, height: Math.max(200, height - 245) }}>
                <GalleryImage
                  key={id}
                  path={row === index ? item.path : item.previewPath}
                  full
                />
              </View>
            </ScrollView>
          )}
        />
        <View style={styles.person}>
          <Pressable
            accessibilityLabel={`View ${photo.owner?.name ?? "member"}’s profile`}
            onPress={() => {
              if (photo.owner) {
                onClose();
                openMemberProfile(photo.owner);
              }
            }}
          >
            <MemberAvatar member={photo.owner} size={34} />
          </Pressable>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.name}>
              {photo.owner?.name ?? "Deleted member"}
            </Text>
            <Text style={styles.date}>
              {new Date(photo.takenAt ?? photo.createdAt).toLocaleDateString(
                "en-AU",
                {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                },
              )}
            </Text>
          </View>

          <Pressable
            style={styles.icon}
            accessibilityLabel="Save photo"
            onPress={() => {
              onSave(photo);
            }}
          >
            <Icon name="download-outline" size={22} color="#fff" />
          </Pressable>
        </View>
        <FlatList
          horizontal
          style={{ flexGrow: 0, maxHeight: 55 }}
          contentContainerStyle={styles.strip}
          showsHorizontalScrollIndicator={false}
          data={photos}
          keyExtractor={(p) => p.id}
          initialNumToRender={8}
          windowSize={3}
          renderItem={({ item: p, index: i }) => (
            <Pressable
              accessibilityLabel={`View photo ${i + 1}`}
              onPress={() => {
                setIndex(i);
                list.current?.scrollToIndex({ index: i, animated: false });
              }}
              style={[styles.thumb, index === i && styles.selected]}
            >
              <GalleryImage path={p.previewPath} />
            </Pressable>
          )}
        />
      </SafeAreaView>
      {children}
    </Popup>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#151713" },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
  },
  icon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  counter: { color: "rgba(255,255,255,0.65)", fontSize: 13 },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  name: { color: "#fff", fontSize: 14, fontWeight: "500" },
  date: { color: "rgba(255,255,255,0.6)", fontSize: 12 },
  strip: {
    flexGrow: 1,
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 18,
    paddingVertical: 7,
  },
  thumb: {
    width: 31,
    height: 37,
    borderRadius: 3,
    overflow: "hidden",
    opacity: 0.45,
  },
  selected: { opacity: 1, borderWidth: 1.5, borderColor: "#fff" },
});
