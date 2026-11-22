import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { MemberSummary } from "../domain/club";
import { normalizePhone } from "../domain/club";
import {
  normalizeEmergencyContact,
  type EmergencyContact,
} from "../domain/emergency-contact";
import { RolePicker } from "./role-picker";
import { AvatarBio } from "./avatar-bio";
import { EmergencyContactFields } from "./emergency-contact-fields";
import { ErrorText, Field, SaveButton, useAction } from "./forms";
import { Icon, Section } from "./ui";
import { closeProfile } from "./close-profile";
import { colors } from "../theme";
import type { ProfileValues } from "../domain/member-profile";
export function ProfileEditor({
  member,
  initial,
  nameLocked,
  canEditBio = false,
  canEditRole = false,
  save,
  footer,
}: {
  member: MemberSummary;
  initial: ProfileValues;
  nameLocked: boolean;
  canEditBio?: boolean;
  canEditRole?: boolean;
  save: (values: ProfileValues) => Promise<void>;
  footer?: (busy: boolean) => ReactNode;
}) {
  const [name, setName] = useState(initial.name);
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [bio, setBio] = useState(initial.bio);
  const [role, setRole] = useState(initial.role ?? member.role);
  const [contact, setContact] = useState(
    initial.contact ?? { name: "", relationship: "", phone: "" },
  );
  const [expanded, setExpanded] = useState(false);
  const action = useAction();
  return (
    <>
      <Section>
        <View style={styles.avatar}>
          <AvatarBio
            member={{ ...member, role, isOfficer: role === "admin" }}
            bio={bio}
            size={80}
          />
        </View>
        <Field
          label="Full name"
          value={name}
          onChangeText={setName}
          editable={!nameLocked && !action.busy}
          textContentType="name"
          maxLength={120}
        />
        {canEditRole && (
          <RolePicker value={role} onChange={setRole} disabled={action.busy} />
        )}
        {canEditBio && (
          <Field
            label="Bio"
            value={bio}
            onChangeText={setBio}
            editable={!action.busy}
            multiline
            maxLength={160}
            textAlignVertical="top"
          />
        )}
        <Field
          label="Phone number"
          value={phone}
          onChangeText={setPhone}
          editable={!action.busy}
          keyboardType="phone-pad"
          maxLength={30}
        />
        <View style={styles.contactSection}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            disabled={action.busy}
            onPress={() => setExpanded(!expanded)}
            style={styles.contactToggle}
          >
            <Text style={styles.contactTitle}>Emergency contact</Text>
            <Icon
              name={expanded ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.olive}
            />
          </Pressable>
          {expanded && (
            <View style={{ paddingBottom: 16 }}>
              <EmergencyContactFields
                value={contact}
                onChange={setContact}
                showHeading={false}
                disabled={action.busy}
              />
            </View>
          )}
        </View>
        <SaveButton
          busy={action.busy}
          onPress={() =>
            void action.run(async () => {
              let emergency: EmergencyContact | null = null;
              if (
                initial.contact ||
                Object.values(contact).some((value) => value.trim())
              ) {
                try {
                  emergency = normalizeEmergencyContact(contact);
                } catch (error) {
                  setExpanded(true);
                  throw error;
                }
              }
              await save({
                name: name.trim(),
                phone: phone.trim() ? normalizePhone(phone) : null,
                contact: emergency,
                bio: bio.trim(),
                ...(canEditRole ? { role } : {}),
              });
              closeProfile();
            })
          }
        />
        <ErrorText message={action.error} />
      </Section>
      {footer?.(action.busy)}
    </>
  );
}
const styles = StyleSheet.create({
  avatar: { alignItems: "center", paddingVertical: 8 },
  contactSection: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  contactToggle: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  contactTitle: { color: colors.forest, fontSize: 15, fontWeight: "600" },
});
