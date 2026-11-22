import { Image, StyleSheet, View } from "react-native";
import { images } from "../data/images";
import { colors } from "../theme";

export function WelcomeCollage() {
  return (
    <View style={styles.collage}>
      <View style={styles.mainPhoto}>
        <Image
          source={images.hero}
          style={styles.groupPhoto}
          accessibilityLabel="Griffith Hiking Club members on a hike"
        />
      </View>
      <View style={styles.row}>
        <Image
          source={images.gorge}
          style={styles.supportingPhoto}
          accessibilityLabel="A hiker beneath a waterfall"
        />
        <Image
          source={images.lookout}
          style={styles.supportingPhoto}
          accessibilityLabel="Club members at a mountain lookout"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  collage: { marginHorizontal: 24, marginBottom: 24, gap: 8 },
  mainPhoto: {
    aspectRatio: 1.4,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: colors.pale,
  },
  groupPhoto: {
    position: "absolute",
    width: "100%",
    // Native Image otherwise supplies the asset's 1,755px intrinsic height,
    // which prevents aspectRatio from sizing this crop to the screen width.
    height: undefined,
    aspectRatio: 1170 / 1755,
    // Keep the group in view instead of centering the trees above them.
    bottom: "-36%",
  },
  row: { flexDirection: "row", gap: 8 },
  supportingPhoto: {
    flex: 1,
    aspectRatio: 0.82,
    borderRadius: 16,
    backgroundColor: colors.pale,
  },
});
