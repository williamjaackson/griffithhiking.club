import { Image } from "expo-image";
import { StyleSheet, Text, View } from "react-native";
import {
  difficulties,
  difficultyLabels,
  type Difficulty,
} from "../domain/club";
import { colors } from "../theme";

// Same scale, colours and mountain path as the main website's Difficulty.astro.
const gradeColors: Record<Difficulty, string> = {
  easy: "#468532",
  "easy-moderate": "#6d7e25",
  moderate: "#9c6d1c",
  "moderate-hard": "#b85d28",
  hard: "#c45245",
};
export function DifficultyRating({
  level,
  showLabel = false,
}: {
  level: Difficulty;
  showLabel?: boolean;
}) {
  const rank = difficulties.indexOf(level) + 1;
  const peaks = Array.from(
    { length: rank },
    (_, i) =>
      `<path transform="translate(${i * 23} 0)" d="M0.5 15 L7 2.5 L13.5 15 Z M11.6 15 L15.6 7.4 L19.5 15 Z"/>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${rank * 23 - 3}" height="16" viewBox="0 0 ${rank * 23 - 3} 16"><g fill="${gradeColors[level]}">${peaks}</g></svg>`;
  return (
    <View
      style={styles.rating}
      accessible
      accessibilityLabel={`Difficulty: ${difficultyLabels[level]}, ${rank} of 5`}
    >
      <Image
        source={{
          uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
        }}
        style={{ width: rank * 23 - 3, height: 16 }}
        contentFit="contain"
      />
      {showLabel && <Text style={styles.label}>{difficultyLabels[level]}</Text>}
    </View>
  );
}
const styles = StyleSheet.create({
  rating: { gap: 8, justifyContent: "center" },
  label: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
