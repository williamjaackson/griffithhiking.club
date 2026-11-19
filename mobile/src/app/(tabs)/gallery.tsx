import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useGalleryAlbums } from "../../data/gallery-hooks";
import { GalleryImage } from "../../components/gallery-image";
import { NothingHere } from "../../components/nothing-here";
import { ErrorText } from "../../components/forms";
import { Icon } from "../../components/ui";
import { colors } from "../../theme";
export default function Gallery() {
  const [search, setSearch] = useState(""),
    [refreshing, setRefreshing] = useState(false);
  const albums = useGalleryAlbums(search);
  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={albums.data}
      numColumns={2}
      columnWrapperStyle={styles.row}
      keyExtractor={(a) => a.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListHeaderComponent={
        <View>
          <View style={styles.search}>
            <Icon name="search" size={20} color={colors.muted} />
            <TextInput
              accessibilityLabel="Search events"
              placeholder="Search events"
              placeholderTextColor={colors.muted}
              value={search}
              onChangeText={setSearch}
              style={styles.input}
              clearButtonMode="while-editing"
            />
          </View>
          <ErrorText message={albums.error} />
        </View>
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.olive}
          onRefresh={() => {
            setRefreshing(true);
            void albums.refresh().finally(() => setRefreshing(false));
          }}
        />
      }
      onEndReached={() => void albums.more()}
      onEndReachedThreshold={0.4}
      ListEmptyComponent={
        albums.loading ? (
          <ActivityIndicator color={colors.olive} />
        ) : search ? (
          <Text style={styles.noResults}>No events found.</Text>
        ) : (
          <NothingHere />
        )
      }
      renderItem={({ item }) => (
        <Pressable
          style={styles.album}
          accessibilityRole="button"
          accessibilityLabel={`${item.title}, ${item.count} photos`}
          onPress={() =>
            router.push({ pathname: "/gallery/[id]", params: { id: item.id } })
          }
        >
          <View style={styles.cover}>
            {item.cover ? (
              <GalleryImage path={item.cover.previewPath} />
            ) : (
              <Icon name="images-outline" size={36} color={colors.olive} />
            )}{" "}
            {item.count > 0 && (
              <View style={styles.count}>
                <Icon name="images-outline" size={12} color="#fff" />
                <Text style={styles.countText}>{item.count}</Text>
              </View>
            )}
          </View>
          <Text style={styles.name}>{item.title}</Text>
          <Text style={styles.date}>
            {new Date(item.date + "T12:00:00").toLocaleDateString("en-AU", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </Text>
        </Pressable>
      )}
    />
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 24,
    width: "100%",
    maxWidth: 700,
    alignSelf: "center",
  },
  row: { gap: 13 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 20,
  },
  input: { flex: 1, minHeight: 44, fontSize: 15, color: colors.ink },
  album: { flex: 1, maxWidth: "48%", marginBottom: 23 },
  cover: {
    aspectRatio: 0.86,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: colors.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  count: {
    position: "absolute",
    bottom: 9,
    right: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(21,23,19,0.7)",
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
  },
  countText: { fontSize: 11, color: "#fff" },
  name: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
    marginTop: 9,
    marginBottom: 4,
    color: colors.ink,
  },
  date: { fontSize: 12, color: colors.muted },
  noResults: { textAlign: "center", padding: 30, color: colors.muted },
});
