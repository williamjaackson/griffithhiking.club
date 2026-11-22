import { MessageMember } from "../../components/chat-profile";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useClub } from "../../data/club-provider";
import { useMemberProfile } from "../../data/member-profile";
import { AvatarBio } from "../../components/avatar-bio";
import { TrailDashboard } from "../../components/trail-dashboard";
import { Button, Icon, Page, Section } from "../../components/ui";
import { ErrorText, useAction } from "../../components/forms";
import { colors, typography } from "../../theme";
import { accountRole } from "../../domain/member-role";
export default function MemberDrawer() {
  const params = useLocalSearchParams<{
    id: string;
    name?: string;
    avatarSeed?: string;
    role?: string;
  }>();
  return <MemberDetails key={params.id} {...params} />;
}
function MemberDetails({
  id,
  name,
  avatarSeed,
  role,
}: {
  id: string;
  name?: string;
  avatarSeed?: string;
  role?: string;
}) {
  const viewer = useClub().member;
  const { data, error, refresh } = useMemberProfile(id);
  const action = useAction();
  const member = data
    ? { ...data, isOfficer: data.role === "admin" }
    : {
        id,
        name: name ?? "Member",
        avatarSeed: avatarSeed || null,
        role: accountRole(role, role === "admin"),
        isOfficer: role === "admin",
      };
  const call = (number: string) =>
    void action.run(async () => {
      if (!/^\+[1-9][0-9]{7,14}$/.test(number))
        throw new Error("Phone number unavailable.");
      await Linking.openURL(`tel:${number}`);
    });
  return (
    <Page detail>
      <Section style={styles.identity}>
        <AvatarBio member={member} bio={data?.bio} />
        <Text style={styles.name}>{member.name}</Text>
        {data?.email && (
          <Text selectable style={styles.email}>
            {data.email}
          </Text>
        )}
        {viewer?.id !== id && data && <MessageMember id={id} />}
      </Section>
      <Section>
        {!data && !error && (
          <ActivityIndicator
            color={colors.olive}
            accessibilityLabel="Loading profile"
          />
        )}
        {data && (
          <TrailDashboard
            stats={data.stats}
            readOnly
            positionLabel={
              data.position
                ? `${data.position.tied ? "Joint " : ""}#${data.position.rank} on the leaderboard`
                : "No rank yet"
            }
          />
        )}
        <ErrorText message={error || action.error} />
        {error && (
          <Button secondary onPress={() => void refresh()}>
            Try again
          </Button>
        )}
      </Section>
      {viewer?.isOfficer && data && (
        <Section>
          {data.phone && (
            <View style={styles.contact}>
              <Text style={styles.label}>Phone number</Text>
              <Pressable
                style={styles.phone}
                accessibilityRole="link"
                accessibilityLabel={`Call ${member.name}`}
                onPress={() => call(data.phone!)}
              >
                <Icon name="call-outline" size={20} color={colors.olive} />
                <Text style={styles.number}>{data.phone}</Text>
              </Pressable>
            </View>
          )}
          {data.emergencyContact && (
            <View style={styles.contact}>
              <Text style={styles.label}>Emergency contact</Text>
              <Text style={styles.contactName}>
                {data.emergencyContact.name}
              </Text>
              <Text style={styles.relationship}>
                {data.emergencyContact.relationship}
              </Text>
              <Pressable
                style={styles.phone}
                accessibilityRole="link"
                accessibilityLabel={`Call ${data.emergencyContact.name}`}
                onPress={() => call(data.emergencyContact!.phone)}
              >
                <Icon name="call-outline" size={20} color={colors.olive} />
                <Text style={styles.number}>{data.emergencyContact.phone}</Text>
              </Pressable>
            </View>
          )}
        </Section>
      )}
      {(viewer?.isOfficer || viewer?.id === id) && (
        <Section>
          <Button
            secondary
            onPress={() =>
              router.push({
                pathname: "/profile",
                params: viewer?.isOfficer ? { id } : {},
              })
            }
          >
            Edit profile
          </Button>
        </Section>
      )}
    </Page>
  );
}
const styles = StyleSheet.create({
  identity: { alignItems: "center", gap: 12, paddingTop: 8, paddingBottom: 8 },
  name: {
    ...typography.display,
    fontSize: 30,
    lineHeight: 39,
    color: colors.forest,
    textAlign: "center",
  },
  email: { fontSize: 14, color: colors.muted, textAlign: "center" },
  contact: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 18,
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
    marginBottom: 6,
  },
  phone: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  number: { fontSize: 17, color: colors.olive },
  contactName: { fontSize: 18, fontWeight: "600", color: colors.ink },
  relationship: { fontSize: 14, color: colors.muted },
});
