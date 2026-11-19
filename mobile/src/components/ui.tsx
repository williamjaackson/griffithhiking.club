import { openMemberProfile } from "./member-profile-link";
import { memberRole } from "../domain/member-role";
import type { PropsWithChildren, ReactNode } from "react";
import { useClub } from "../data/club-provider";
import { MemberAvatar } from "./member-avatar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ClubBrand } from "./club-brand";
import { colors, fonts, typography } from "../theme";

export { Ionicons as Icon };

export function Page({
  children,
  detail = false,
  footer,
  refreshing = false,
  onRefresh,
  tabBody = false,
}: PropsWithChildren<{
  detail?: boolean;
  footer?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  tabBody?: boolean;
}>) {
  return (
    <SafeAreaView
      style={styles.safe}
      edges={
        tabBody
          ? ["left", "right"]
          : detail
            ? ["bottom", "left", "right"]
            : ["top", "left", "right"]
      }
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          directionalLockEnabled
          alwaysBounceVertical
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.olive}
                colors={[colors.olive]}
              />
            ) : undefined
          }
          contentContainerStyle={[
            styles.content,
            detail && styles.detailContent,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.width}>{children}</View>
        </ScrollView>
        {footer && <View style={styles.footer}>{footer}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function LoadingScreen() {
  return (
    <SafeAreaView
      style={[styles.safe, { alignItems: "center", justifyContent: "center" }]}
    >
      <ActivityIndicator
        size="large"
        color={colors.olive}
        accessibilityLabel="Loading"
      />
    </SafeAreaView>
  );
}

export function ClubHeader() {
  const { member } = useClub();
  return (
    <ClubBrand style={styles.club} onPress={() => router.navigate("/")}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          memberRole(member) === "default"
            ? "View your profile"
            : `View your profile, ${memberRole(member)}`
        }
        onPress={() => member && openMemberProfile(member)}
        style={styles.avatar}
      >
        <MemberAvatar member={member} />
      </Pressable>
    </ClubBrand>
  );
}

export function Heading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {subtitle && <Text style={styles.body}>{subtitle}</Text>}
    </View>
  );
}

export function Body({ children }: PropsWithChildren) {
  return <Text style={styles.body}>{children}</Text>;
}
export function Section({
  children,
  style,
}: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.section, style]}>{children}</View>;
}
export function Button({
  children,
  onPress,
  secondary = false,
  destructive = false,
  disabled = false,
}: PropsWithChildren<{
  onPress: () => void;
  secondary?: boolean;
  destructive?: boolean;
  disabled?: boolean;
}>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondary,
        destructive && { backgroundColor: colors.danger },
        (pressed || disabled) && { opacity: 0.55 },
      ]}
    >
      <Text style={[styles.buttonText, secondary && { color: colors.forest }]}>
        {children}
      </Text>
    </Pressable>
  );
}
export function EmptyState({
  title,
  message,
}: {
  title: string;
  message?: string;
}) {
  return (
    <Section style={styles.empty}>
      <Ionicons name="leaf-outline" size={36} color={colors.olive} />
      <Text style={styles.emptyTitle}>{title}</Text>
      {message && <Body>{message}</Body>}
    </Section>
  );
}

const styles = StyleSheet.create({
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: colors.paper,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  safe: { flex: 1, backgroundColor: colors.paper },
  content: { paddingBottom: 28 },
  detailContent: { paddingTop: 16 },
  width: { width: "100%", maxWidth: 600, alignSelf: "center" },
  club: { paddingTop: 12, paddingBottom: 0, marginBottom: 24 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { padding: 24, paddingBottom: 20, gap: 10 },
  title: {
    ...typography.display,
    fontSize: 32,
    lineHeight: 40,
    color: colors.ink,
  },
  body: { fontSize: 15, lineHeight: 23, color: colors.muted },
  section: { paddingHorizontal: 24, gap: 16, marginBottom: 20 },
  button: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: colors.olive,
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
  },
  secondary: { backgroundColor: colors.pale },
  buttonText: {
    color: colors.card,
    fontWeight: "600",
    fontSize: 15,
    textAlign: "center",
  },
  empty: { paddingVertical: 24, alignItems: "center" },
  emptyTitle: {
    fontFamily: fonts.editorial,
    color: colors.ink,
    fontSize: 28,
    textAlign: "center",
  },
});
