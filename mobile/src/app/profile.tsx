import { useLocalSearchParams, Stack } from "expo-router";
import { useClub } from "../data/club-provider";
import { useMemberProfile } from "../data/member-profile";
import { updateMemberProfile } from "../data/profile-editing";
import { ProfileEditor } from "../components/profile-editor";
import { AccountActions } from "../components/account-actions";
import { Button, LoadingScreen, Page, Section } from "../components/ui";
import { ErrorText } from "../components/forms";
import type { MemberProfile } from "../domain/member-profile";
export default function Profile() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { member, account, updateProfile } = useClub();
  if (!member) return <LoadingScreen />;
  if (id && id !== member.id && !member.isOfficer) return null;
  if (member.isOfficer)
    return <ManagedProfile key={id ?? member.id} id={id ?? member.id} />;
  return (
    <Page detail>
      <ProfileEditor
        member={member}
        footer={(busy) => <AccountActions disabled={busy} />}
        nameLocked={Boolean(account?.suggested_name?.trim())}
        initial={{
          name: account?.suggested_name?.trim() || member.name,
          phone: member.phone,
          contact: account?.emergency_contact ?? null,
          bio: "",
        }}
        save={async (values) => {
          if (!values.contact)
            throw new Error("An emergency contact is required.");
          await updateProfile(values.name, values.phone, values.contact);
        }}
      />
    </Page>
  );
}
function ManagedProfile({ id }: { id: string }) {
  const { data, error, refresh } = useMemberProfile(id);
  const self = useClub().member?.id === id;
  if (!data && !error) return <LoadingScreen />;
  if (!data?.editVersion)
    return (
      <Page detail>
        <Section>
          <ErrorText message={error ?? "Admin access required."} />
          <Button secondary onPress={() => void refresh()}>
            Try again
          </Button>
        </Section>
        {self && <AccountActions />}
      </Page>
    );
  return <ManagedEditor key={data.editVersion} profile={data} />;
}
function ManagedEditor({ profile }: { profile: MemberProfile }) {
  const { member, refreshAccount } = useClub();
  const self = member?.id === profile.id;
  return (
    <Page detail>
      <Stack.Screen
        options={{ title: self ? "Your profile" : "Edit profile" }}
      />
      <ProfileEditor
        member={{ ...profile, isOfficer: profile.role === "admin" }}
        nameLocked={Boolean(profile.nameLocked)}
        canEditBio
        canEditRole={!self}
        footer={self ? (busy) => <AccountActions disabled={busy} /> : undefined}
        initial={{
          name: profile.managedName ?? profile.name,
          phone: profile.phone ?? null,
          contact: profile.emergencyContact ?? null,
          bio: profile.bio,
          role: profile.role,
        }}
        save={async (values) => {
          await updateMemberProfile(profile, values);
          if (self) await refreshAccount();
        }}
      />
    </Page>
  );
}
