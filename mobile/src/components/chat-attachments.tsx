import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { PendingPhoto, Photo } from "../domain/photos";
import { ChatPhoto } from "./chat-photo";
import { Icon } from "./ui";
import { colors } from "../theme";
export function ChatAttachments({
  photos,
  disabled,
  onOpen,
  onRemove,
}: {
  photos: PendingPhoto[];
  disabled: boolean;
  onOpen: (photo: Photo) => void;
  onRemove: (photo: PendingPhoto) => void;
}) {
  return (
    <ScrollView
      style={styles.tray}
      horizontal
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      {photos.map((photo) => (
        <View key={photo.id}>
          <ChatPhoto photo={photo} compact onOpen={onOpen} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove photo"
            disabled={disabled}
            hitSlop={8}
            style={styles.remove}
            onPress={() => onRemove(photo)}
          >
            <Icon name="close" size={15} color={colors.card} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  tray: { flexGrow: 0, flexShrink: 0, height: 94 },
  content: { paddingHorizontal: 16, gap: 10, paddingTop: 8 },
  remove: {
    position: "absolute",
    right: -4,
    top: -2,
    backgroundColor: colors.forest,
    width: 23,
    height: 23,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
});
