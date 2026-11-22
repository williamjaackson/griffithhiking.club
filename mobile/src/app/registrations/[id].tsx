import { Popup as Modal } from "../../components/popup";
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useClub } from "../../data/club-provider";
import {
  useEventRegistrations,
  manageEventRegistration,
} from "../../data/event-registrations";
import { usePageRefresh } from "../../data/use-page-refresh";
import { canManageEventRegistrations } from "../../domain/member-role";
import type {
  EventRegistrant,
  RegistrationGroup,
} from "../../domain/event-registrations";
import { MemberAvatar } from "../../components/member-avatar";
import { MemberProfileLink } from "../../components/member-profile-link";
import { NothingHere } from "../../components/nothing-here";
import { ErrorText, useAction } from "../../components/forms";
import { Button, Icon } from "../../components/ui";
import { colors, typography } from "../../theme";
export default function RegistrationRoute() {
  const { id, group } = useLocalSearchParams<{ id: string; group?: string }>();
  const { member } = useClub();
  if (!canManageEventRegistrations(member)) return null;
  return (
    <Registrations
      key={id}
      eventId={id}
      initialGroup={group === "pending" ? "pending" : "confirmed"}
    />
  );
}
function Registrations({
  eventId,
  initialGroup,
}: {
  eventId: string;
  initialGroup: RegistrationGroup;
}) {
  const roster = useEventRegistrations(eventId);
  const action = useAction();
  const page = usePageRefresh([roster.refresh], {
    attendance: false,
    onStart: action.clearError,
  });
  const [group, setGroup] = useState(initialGroup);
  const [query, setQuery] = useState("");
  const [removing, setRemoving] = useState<EventRegistrant | null>(null);
  const selectedGroup =
    group === "pending" && roster.data?.mode === "open" ? "confirmed" : group;
  const members = (roster.data?.members ?? [])
    .filter(
      (m) =>
        m.status === selectedGroup &&
        m.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    )
    .map((m) => ({ ...m, isOfficer: m.role === "admin" }));
  const change = (member: EventRegistrant, status: "confirmed" | "declined") =>
    void action.run(async () => {
      try {
        await manageEventRegistration(eventId, member, status);
      } catch (error) {
        setRemoving(null);
        await roster.refresh();
        throw error;
      }
      setRemoving(null);
      await roster.refresh();
    });
  return (
    <SafeAreaView edges={["left", "right", "bottom"]} style={styles.page}>
      <View style={styles.content}>
        <View style={styles.header}>
          <View style={styles.tabs}>
            {(
              [
                "confirmed",
                ...(roster.data?.mode === "approval"
                  ? (["pending"] as const)
                  : []),
              ] as const
            ).map((status) => (
              <Pressable
                key={status}
                accessibilityRole="tab"
                accessibilityState={{ selected: selectedGroup === status }}
                onPress={() => {
                  setGroup(status);
                  action.clearError();
                }}
                style={[
                  styles.tab,
                  selectedGroup === status && styles.selectedTab,
                ]}
              >
                <Text
                  style={[
                    styles.tabLabel,
                    selectedGroup === status && styles.selectedLabel,
                  ]}
                >
                  {status === "confirmed" ? "Registered" : "Awaiting"} ·{" "}
                  {roster.data?.counts[status] ?? "—"}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.search}>
            <Icon name="search-outline" size={20} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search members"
              accessibilityLabel="Search registrations"
              placeholderTextColor={colors.muted}
              autoCorrect={false}
              maxLength={120}
              style={styles.input}
            />
            {query.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setQuery("")}
                style={styles.clear}
              >
                <Icon name="close-circle" size={20} color={colors.muted} />
              </Pressable>
            )}
          </View>
          {((roster.data?.counts.declined ?? 0) > 0 ||
            selectedGroup === "declined") && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: selectedGroup === "declined" }}
              onPress={() => {
                setGroup(
                  selectedGroup === "declined" ? "confirmed" : "declined",
                );
                action.clearError();
              }}
              style={styles.removedLink}
            >
              <Text style={styles.removedLabel}>
                Removed · {roster.data?.counts.declined ?? "—"}
              </Text>
            </Pressable>
          )}
          <ErrorText message={action.error || roster.error} />
          {roster.error && (
            <Button secondary onPress={() => void roster.refresh()}>
              Try again
            </Button>
          )}
        </View>
        <FlatList
          data={members}
          keyExtractor={(m) => m.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.list}
          refreshing={page.refreshing}
          onRefresh={() => void page.refresh()}
          renderItem={({ item }) => (
            <View style={styles.member}>
              <MemberProfileLink member={item} style={styles.identity}>
                <MemberAvatar member={item} size={42} />
                <Text style={styles.name}>{item.name}</Text>
              </MemberProfileLink>
              {item.status !== "confirmed" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Approve ${item.name}`}
                  disabled={action.busy || Boolean(roster.error)}
                  onPress={() => change(item, "confirmed")}
                  style={({ pressed }) => [
                    styles.iconButton,
                    styles.approve,
                    (pressed || action.busy || Boolean(roster.error)) &&
                      styles.dim,
                  ]}
                >
                  <Icon name="checkmark" size={23} color={colors.olive} />
                </Pressable>
              )}
              {item.status !== "declined" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.name}’s registration`}
                  disabled={action.busy || Boolean(roster.error)}
                  onPress={() => {
                    action.clearError();
                    setRemoving(item);
                  }}
                  style={({ pressed }) => [
                    styles.iconButton,
                    (pressed || action.busy || Boolean(roster.error)) &&
                      styles.dim,
                  ]}
                >
                  <Icon
                    name="person-remove-outline"
                    size={21}
                    color={colors.danger}
                  />
                </Pressable>
              )}
            </View>
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={
            !roster.data && !roster.error ? (
              <ActivityIndicator
                color={colors.olive}
                accessibilityLabel="Loading registrations"
                style={styles.empty}
              />
            ) : !roster.error ? (
              query.trim() ? (
                <Text style={styles.empty}>No members found.</Text>
              ) : (
                <NothingHere />
              )
            ) : undefined
          }
        />
      </View>
      <Modal
        transparent
        visible={Boolean(removing)}
        onRequestClose={() => {
          if (!action.busy) setRemoving(null);
        }}
      >
        <View style={styles.scrim}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close"
            disabled={action.busy}
            onPress={() => setRemoving(null)}
          />
          <View style={styles.dialog} accessibilityViewIsModal>
            <Text style={styles.heading}>Remove registration?</Text>
            <Text style={styles.removingName}>{removing?.name}</Text>
            <Button
              destructive
              disabled={action.busy}
              onPress={() => removing && change(removing, "declined")}
            >
              Remove registration
            </Button>
            <Button
              secondary
              disabled={action.busy}
              onPress={() => setRemoving(null)}
            >
              Cancel
            </Button>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flex: 1, width: "100%", maxWidth: 540, alignSelf: "center" },
  header: { padding: 24, paddingBottom: 12, gap: 16 },
  tabs: {
    flexDirection: "row",
    padding: 4,
    backgroundColor: colors.pale,
    borderRadius: 14,
    gap: 4,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  selectedTab: { backgroundColor: colors.card },
  tabLabel: { fontSize: 14, color: colors.muted, fontWeight: "500" },
  selectedLabel: { color: colors.forest, fontWeight: "600" },
  search: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.ink,
  },
  clear: {
    width: 32,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  removedLink: {
    alignSelf: "flex-end",
    minHeight: 32,
    justifyContent: "center",
  },
  removedLabel: {
    color: colors.muted,
    fontSize: 13,
    textDecorationLine: "underline",
  },
  list: { paddingHorizontal: 24, paddingBottom: 24 },
  member: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
  },
  identity: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
  },
  name: { flex: 1, fontSize: 16, lineHeight: 23, color: colors.forest },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  approve: { backgroundColor: colors.pale },
  dim: { opacity: 0.5 },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: 54,
  },
  empty: { paddingVertical: 28, textAlign: "center", color: colors.muted },
  scrim: {
    flex: 1,
    padding: 24,
    backgroundColor: colors.scrim,
    alignItems: "center",
    justifyContent: "center",
  },
  dialog: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.paper,
    padding: 24,
    borderRadius: 20,
    gap: 16,
  },
  heading: {
    ...typography.display,
    fontSize: 26,
    lineHeight: 34,
    color: colors.forest,
  },
  removingName: { fontSize: 17, color: colors.ink, marginBottom: 4 },
});
