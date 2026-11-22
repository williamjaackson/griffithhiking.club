import { router } from "expo-router";
import { SafetyLink } from "../components/content-report";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useClub } from "../data/club-provider";
import { ClubBrand } from "../components/club-brand";
import { WelcomeCollage } from "../components/welcome-collage";
import {
  Body,
  Button,
  Heading,
  Icon,
  LoadingScreen,
  Page,
  Section,
} from "../components/ui";
import { ErrorText, Field, SaveButton, useAction } from "../components/forms";
import { normalizeAustralianMobile } from "../domain/club";
import { EmergencyContactFields } from "../components/emergency-contact-fields";
import { normalizeEmergencyContact } from "../domain/emergency-contact";
import { colors } from "../theme";

const onboardingSteps = ["Name", "Phone", "Emergency"];

function OnboardingProgress({ current }: { current: number }) {
  return (
    <View
      style={styles.progress}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Onboarding"
      accessibilityValue={{
        min: 1,
        max: onboardingSteps.length,
        now: current + 1,
        text: `Step ${current + 1} of ${onboardingSteps.length}: ${onboardingSteps[current]}`,
      }}
    >
      {onboardingSteps.map((label, index) => (
        <View key={label} style={styles.progressStep}>
          <View
            style={[
              styles.progressBar,
              index <= current && styles.progressFilled,
            ]}
          />
          <Text
            style={[
              styles.progressLabel,
              index === current && styles.progressCurrent,
            ]}
          >
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

export default function Welcome() {
  const club = useClub();
  const action = useAction();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [step, setStep] = useState<"name" | "phone" | "emergency">("name");
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  const [contact, setContact] = useState({
    name: "",
    relationship: "",
    phone: "",
  });
  const [deleteText, setDeleteText] = useState("");
  const [showAccountOptions, setShowAccountOptions] = useState(false);
  if (!club.configured)
    return (
      <Page>
        <Heading
          title="Sign-in unavailable"
          subtitle="Contact the club for an updated app."
        />
      </Page>
    );
  if (club.loading) return <LoadingScreen />;
  if (club.session && club.error)
    return (
      <Page>
        <Heading title="Connection error" subtitle={club.error} />
        <Section>
          <SaveButton
            busy={action.busy}
            title="Try again"
            onPress={() => void action.run(club.refreshAccount)}
          />
          <Button secondary onPress={() => void action.run(club.signOut)}>
            Sign out
          </Button>
          <ErrorText message={action.error} />
        </Section>
      </Page>
    );
  if (club.session && club.account && !club.account.eligible)
    return (
      <Page>
        <Heading
          title={
            club.account.suspended
              ? "Account suspended"
              : "Student account required"
          }
          subtitle={
            club.account.suspended
              ? "Contact the club to appeal this decision."
              : "Use your @griffithuni.edu.au account. If it was rejected, retry or contact the club."
          }
        />
        <Section>
          <SaveButton
            busy={action.busy}
            title="Try again"
            onPress={() => void action.run(club.refreshAccount)}
          />
          <Button secondary onPress={() => void action.run(club.signOut)}>
            Use a different account
          </Button>
          <SafetyLink onPress={() => router.push("/safety")} />
          <ErrorText message={action.error} />
        </Section>
        <Section>
          <Button
            secondary
            onPress={() => setShowAccountOptions(!showAccountOptions)}
          >
            {showAccountOptions ? "Hide account options" : "Account options"}
          </Button>
          {showAccountOptions && (
            <>
              <Body>
                Permanently deletes your club account, not your Microsoft
                account.
              </Body>
              <Field
                label="Type DELETE to remove your club account"
                value={deleteText}
                onChangeText={setDeleteText}
                autoCapitalize="characters"
              />
              <Button
                secondary
                disabled={deleteText !== "DELETE" || action.busy}
                onPress={() => void action.run(club.deleteAccount)}
              >
                Delete club account
              </Button>
            </>
          )}
        </Section>
      </Page>
    );
  if (club.session && club.account?.eligible) {
    const suggested = club.account.suggested_name;
    const existingMember = club.account.member;
    const needsContact = Boolean(existingMember) || step === "emergency";
    const needsName = !needsContact && !suggested && step === "name";
    return (
      <Page>
        <ClubBrand />
        <OnboardingProgress current={needsContact ? 2 : needsName ? 0 : 1} />
        <Section>
          {needsName ? (
            <>
              <Field
                label="Full name"
                value={name}
                onChangeText={setName}
                textContentType="name"
                autoComplete="name"
                maxLength={120}
              />
              <Button
                disabled={name.trim().length < 2}
                onPress={() => setStep("phone")}
              >
                Continue
              </Button>
            </>
          ) : needsContact ? (
            <>
              <EmergencyContactFields value={contact} onChange={setContact} />
              <SaveButton
                busy={action.busy}
                title={existingMember ? "Save contact" : "Join the club"}
                onPress={() =>
                  void action.run(() =>
                    club.onboard(
                      suggested || existingMember?.name || name.trim(),
                      existingMember ? existingMember.phone : savedPhone,
                      normalizeEmergencyContact(contact),
                    ),
                  )
                }
              />
            </>
          ) : (
            <>
              <Field
                label="Phone number"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                placeholder="0412 345 678"
                maxLength={30}
              />
              <SaveButton
                busy={action.busy}
                title="Continue"
                onPress={() =>
                  void action.run(async () => {
                    setSavedPhone(normalizeAustralianMobile(phone));
                    setStep("emergency");
                  })
                }
              />
              <Pressable
                accessibilityRole="button"
                disabled={action.busy}
                onPress={() =>
                  void action.run(async () => {
                    setSavedPhone(null);
                    setStep("emergency");
                  })
                }
                accessibilityHint="Skip phone number and continue"
                style={styles.textButton}
              >
                <Text style={styles.link}>
                  I don’t have an Australian mobile phone number
                </Text>
              </Pressable>
              {!suggested && (
                <Pressable
                  accessibilityRole="button"
                  disabled={action.busy}
                  style={styles.textButton}
                  onPress={() => setStep("name")}
                >
                  <Text style={styles.link}>Back</Text>
                </Pressable>
              )}
            </>
          )}
          <ErrorText message={action.error} />
        </Section>
      </Page>
    );
  }
  return (
    <Page>
      <ClubBrand />
      <WelcomeCollage />
      <Section>
        <SaveButton
          busy={action.busy}
          title="Continue with Microsoft"
          onPress={() => void action.run(club.signIn)}
        />
        <View style={styles.callout}>
          <Icon
            name="information-circle-outline"
            size={17}
            color={colors.muted}
          />
          <Text style={styles.calloutText}>
            Use your @griffithuni.edu.au account.
          </Text>
        </View>
        <ErrorText message={action.error || club.error} />
        <SafetyLink onPress={() => router.push("/safety")} />
      </Section>
    </Page>
  );
}
const styles = StyleSheet.create({
  progress: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 4,
    paddingBottom: 32,
  },
  progressStep: { flex: 1, gap: 8 },
  progressBar: { height: 3, borderRadius: 2, backgroundColor: colors.border },
  progressFilled: { backgroundColor: colors.olive },
  progressLabel: { fontSize: 12, color: colors.muted },
  progressCurrent: { color: colors.forest, fontWeight: "600" },
  callout: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    justifyContent: "center",
  },
  calloutText: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
  },
  textButton: {
    minHeight: 44,
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  link: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.olive,
    textDecorationLine: "underline",
  },
});
