import { KeyboardProvider } from "react-native-keyboard-controller";
import { ChatsProvider } from "../data/chats";
import { canEditEvents, canViewMemberDirectory } from "../domain/member-role";
import { useEffect } from "react";
import { Anton_400Regular } from "@expo-google-fonts/anton/400Regular";
import { Newsreader_400Regular } from "@expo-google-fonts/newsreader/400Regular";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { ClubProvider, useClub } from "../data/club-provider";
import { colors } from "../theme";
import { PushNotifications } from "../components/push-notifications";
import { CheckInBackground } from "../components/checkin-background";
import { sheetOptions } from "../components/sheet-options";
import { GestureHandlerRootView } from "react-native-gesture-handler";
export { ErrorBoundary } from "expo-router";
void SplashScreen.preventAutoHideAsync();
function Navigation() {
  const { onboardingComplete, loading, member } = useClub();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.paper },
        headerTintColor: colors.forest,
        headerShadowVisible: false,
        headerBackTitle: "Back",
        contentStyle: { backgroundColor: colors.paper },
      }}
    >
      <Stack.Protected guard={!onboardingComplete || loading}>
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={onboardingComplete && !loading}>
        <Stack.Screen
          name="(tabs)"
          activityEnabled={false}
          options={{ headerShown: false }}
        />
        <Stack.Screen name="gallery/[id]" options={{ title: "" }} />
        <Stack.Screen name="chat/[id]" options={{ title: "" }} />
        <Stack.Screen
          name="chat/settings"
          options={{ title: "Chat settings" }}
        />
        <Stack.Screen
          name="chat/search"
          options={{ title: "Search messages" }}
        />
        <Stack.Screen name="chat/pins" options={{ title: "Pinned messages" }} />
        <Stack.Screen name="chat/people" options={{ title: "Members" }} />
        <Stack.Screen name="events/[id]" options={{ title: "" }} />
        <Stack.Screen name="hikes" options={{ title: "Your events" }} />
        <Stack.Screen
          name="member/[id]"
          options={{ ...sheetOptions, title: "Profile" }}
        />
        <Stack.Screen name="leaderboard" options={{ title: "Leaderboard" }} />
        <Stack.Screen name="check-in/[id]" options={{ title: "Check-in" }} />
        <Stack.Protected guard={canViewMemberDirectory(member)}>
          <Stack.Screen
            name="registrations/[id]"
            options={{ title: "Registrations" }}
          />
        </Stack.Protected>
        <Stack.Protected guard={canEditEvents(member)}>
          <Stack.Screen
            name="admin/drafts"
            options={{ title: "Draft events" }}
          />
          <Stack.Screen
            name="admin/create-hike"
            options={{ ...sheetOptions, title: "Create event" }}
          />
          <Stack.Screen
            name="admin/edit-hike"
            options={{ ...sheetOptions, title: "Edit event" }}
          />
        </Stack.Protected>
        <Stack.Screen
          name="profile"
          options={{
            ...sheetOptions,
            title: "Your profile",
          }}
        />
      </Stack.Protected>
      <Stack.Screen name="safety" options={{ title: "Safety and contact" }} />
      <Stack.Protected guard={onboardingComplete && !!member?.isOfficer}>
        <Stack.Screen
          name="admin/moderation"
          options={{ title: "Review content" }}
        />
      </Stack.Protected>
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
    </Stack>
  );
}
export default function RootLayout() {
  const [loaded, error] = useFonts({ Anton_400Regular, Newsreader_400Regular });
  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync();
  }, [loaded, error]);
  if (error) throw error;
  if (!loaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider preload={false}>
        <ClubProvider>
          <StatusBar style="dark" />
          <CheckInBackground />
          <ChatsProvider>
            <Navigation />
          </ChatsProvider>
          <PushNotifications />
        </ClubProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
