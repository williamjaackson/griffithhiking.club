import { Popup as Modal } from "./popup";
import { useDeferredMemberProfile } from "./deferred-member-profile";
import { openMemberProfile } from "./member-profile-link";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { EventOrganiser } from "../domain/club";
import { searchOrganisers } from "../data/organisers";
import { colors } from "../theme";
import { ErrorText } from "./forms";
import { MemberAvatar } from "./member-avatar";
import { Button, Icon } from "./ui";

export function OrganiserPicker({
  value,
  onChange,
  disabled,
}: {
  value: EventOrganiser | null;
  onChange: (organiser: EventOrganiser | null) => void;
  disabled: boolean;
}) {
  const profile = useDeferredMemberProfile();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const choose = (organiser: EventOrganiser | null) => {
    onChange(organiser);
    close();
  };
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>Organiser</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          value ? `Organiser: ${value.name}` : "Choose organiser"
        }
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.field,
          (pressed || disabled) && { opacity: 0.55 },
        ]}
      >
        {value && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View ${value.name}’s profile`}
            onPress={(e) => {
              e.stopPropagation();
              openMemberProfile(value);
            }}
          >
            <MemberAvatar member={value} size={32} />
          </Pressable>
        )}
        <Text style={[styles.name, !value && { color: colors.muted }]}>
          {value?.name ?? "Choose organiser"}
        </Text>
        <Icon name="chevron-down" size={18} color={colors.olive} />
      </Pressable>
      <Modal
        onDismiss={profile.onDismiss}
        transparent
        visible={open}
        onRequestClose={close}
      >
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close organiser picker"
            onPress={close}
          />
          {open && (
            <OrganiserChoices
              selected={value}
              choose={choose}
              close={close}
              inspect={(member) => profile.open(member, close)}
            />
          )}
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
function OrganiserChoices({
  inspect,
  selected,
  choose,
  close,
}: {
  inspect: (member: EventOrganiser) => void;
  selected: EventOrganiser | null;
  choose: (organiser: EventOrganiser | null) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<EventOrganiser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () => {
        void searchOrganisers(query)
          .then((results) => {
            if (active) setOptions(results);
          })
          .catch(() => {
            if (active) {
              setOptions([]);
              setError("Members couldn’t be loaded. Try again.");
            }
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      },
      query ? 250 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, retry]);
  return (
    <View style={styles.dialog} accessibilityViewIsModal>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>
          Organiser
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close organiser picker"
          onPress={close}
          style={styles.close}
        >
          <Icon name="close" size={22} color={colors.olive} />
        </Pressable>
      </View>
      <TextInput
        accessibilityLabel="Search members"
        placeholder="Search members"
        placeholderTextColor={colors.muted}
        value={query}
        onChangeText={(value) => {
          setLoading(true);
          setError(null);
          setQuery(value);
        }}
        maxLength={120}
        autoCorrect={false}
        style={styles.search}
      />
      <ScrollView
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 4 }}
      >
        {loading ? (
          <ActivityIndicator
            color={colors.olive}
            accessibilityLabel="Loading members"
            style={{ margin: 20 }}
          />
        ) : error ? (
          <View style={{ gap: 12 }}>
            <ErrorText message={error} />
            <Button
              secondary
              onPress={() => {
                setLoading(true);
                setError(null);
                setRetry((v) => v + 1);
              }}
            >
              Try again
            </Button>
          </View>
        ) : options.length === 0 ? (
          <Text style={styles.empty}>No members found.</Text>
        ) : (
          options.map((organiser) => (
            <Pressable
              key={organiser.id}
              accessibilityRole="button"
              accessibilityLabel={organiser.name}
              accessibilityState={{ selected: selected?.id === organiser.id }}
              onPress={() => choose(organiser)}
              style={({ pressed }) => [
                styles.option,
                (pressed || selected?.id === organiser.id) && {
                  backgroundColor: colors.pale,
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View ${organiser.name}’s profile`}
                onPress={(e) => {
                  e.stopPropagation();
                  inspect(organiser);
                }}
              >
                <MemberAvatar member={organiser} size={36} />
              </Pressable>
              <Text style={styles.name}>{organiser.name}</Text>
              {selected?.id === organiser.id && (
                <Icon name="checkmark" size={20} color={colors.olive} />
              )}
            </Pressable>
          ))
        )}
      </ScrollView>
      {selected && (
        <Pressable
          accessibilityRole="button"
          onPress={() => choose(null)}
          style={styles.clear}
        >
          <Text style={styles.clearText}>Clear organiser</Text>
        </Pressable>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: "600", color: colors.ink },
  field: {
    minHeight: 56,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  name: { flex: 1, color: colors.forest, fontSize: 16, lineHeight: 22 },
  overlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: colors.scrim,
  },
  dialog: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "85%",
    borderRadius: 20,
    padding: 20,
    gap: 12,
    backgroundColor: colors.paper,
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { color: colors.forest, fontSize: 22, fontWeight: "600" },
  close: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  search: {
    minHeight: 50,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    color: colors.ink,
    fontSize: 16,
  },
  list: { maxHeight: 300, flexShrink: 1 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    padding: 10,
    gap: 12,
    minHeight: 56,
    borderRadius: 12,
  },
  empty: { color: colors.muted, paddingVertical: 16, fontSize: 15 },
  clear: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  clearText: { color: colors.olive, fontSize: 14, fontWeight: "600" },
});
