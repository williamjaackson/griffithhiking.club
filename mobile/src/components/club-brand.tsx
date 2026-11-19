import { useState, type PropsWithChildren } from "react";
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { clubLogo } from "../data/images";
import { colors, typography } from "../theme";

export function ClubBrand({
  children,
  style,
  onPress,
}: PropsWithChildren<{
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}>) {
  const [titleWidth, setTitleWidth] = useState(240);
  const BrandContainer = onPress ? Pressable : View;
  return (
    <View style={[styles.brand, style]}>
      <BrandContainer
        style={styles.identity}
        onPress={onPress}
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityLabel={onPress ? "Griffith Hiking Club, home" : undefined}
      >
        <Image source={clubLogo} style={styles.logo} />
        <Text
          accessibilityRole="header"
          style={[styles.title, { fontSize: Math.min(28, titleWidth / 8.3) }]}
          onLayout={({ nativeEvent }) =>
            setTitleWidth(nativeEvent.layout.width)
          }
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          Griffith Hiking Club
        </Text>
      </BrandContainer>
      {children}
    </View>
  );
}
const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: 10, padding: 24 },
  identity: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  logo: { width: 40, height: 40, flexShrink: 0 },
  title: {
    flex: 1,
    minWidth: 0,
    ...typography.display,
    lineHeight: 36,
    color: colors.ink,
  },
});
