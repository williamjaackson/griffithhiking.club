import { MemberProfileLink } from "../../components/member-profile-link";
import { usePageRefresh } from "../../data/use-page-refresh";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { useClub } from "../../data/club-provider";
import { membershipStatus, formatDate } from "../../domain/club";
import { qrImageUri } from "../../domain/trail-pass";
import { Body, Button, Icon, Page, Section } from "../../components/ui";
import { colors, fonts, typography } from "../../theme";
import { useTrailPass } from "../../data/use-trail-pass";
import { WirelessCheckIn } from "../../components/wireless-checkin";
import { ErrorText } from "../../components/forms";

export default function Membership() {
  const { member, refreshAccount } = useClub();
  const [qrSize, setQrSize] = useState(240);
  const [errorResetVersion, setErrorResetVersion] = useState(0);
  // This value is the barcode content, independent of the ticket's presentation.
  // Wallet issuance must use the same value rather than a separate Wallet URL.
  const trailPass = useTrailPass();
  const barcodeValue = trailPass.pass?.barcode ?? null;
  const qr = useMemo(
    () => (barcodeValue ? qrImageUri(barcodeValue) : null),
    [barcodeValue],
  );
  useFocusEffect(
    useCallback(() => {
      void refreshAccount();
    }, [refreshAccount]),
  );
  const page = usePageRefresh([() => trailPass.refresh()], {
    onStart: () => setErrorResetVersion((version) => version + 1),
  });
  if (!member) return null;
  const status = membershipStatus(member);
  return (
    <Page
      tabBody
      refreshing={page.refreshing}
      onRefresh={() => void page.refresh()}
    >
      <Section>
        <View style={styles.ticket}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>
              Trail pass
            </Text>
            <View accessible={false} accessibilityElementsHidden>
              <Icon name="trail-sign-outline" size={28} color={colors.sand} />
            </View>
          </View>
          <View
            style={styles.body}
            onLayout={({ nativeEvent }) =>
              setQrSize(
                Math.max(1, Math.min(264, nativeEvent.layout.width - 32)),
              )
            }
          >
            <MemberProfileLink member={member}>
              <Text style={styles.name}>{member.name}</Text>
            </MemberProfileLink>
            {qr ? (
              <Image
                source={{ uri: qr }}
                style={[styles.qr, { width: qrSize, height: qrSize }]}
                contentFit="contain"
                accessible
                accessibilityLabel="Your trail pass QR code"
              />
            ) : (
              <View
                style={{
                  width: qrSize,
                  minHeight: qrSize,
                  justifyContent: "center",
                  gap: 12,
                }}
              >
                <Body>
                  {trailPass.busy
                    ? "Loading your pass…"
                    : "Connect once to save your trail pass for offline use."}
                </Body>
                <ErrorText message={trailPass.error} />
                {!trailPass.busy && (
                  <Button secondary onPress={() => void trailPass.refresh()}>
                    Load trail pass
                  </Button>
                )}
              </View>
            )}
          </View>
          <View style={styles.stub}>
            <View style={styles.perforation} />
            <View style={[styles.notch, styles.leftNotch]} />
            <View style={[styles.notch, styles.rightNotch]} />
            <Text selectable style={styles.number}>
              {member.number}
            </Text>
            {member.validUntil && (
              <Text style={styles.expiry}>
                Valid until {formatDate(member.validUntil)}
              </Text>
            )}
          </View>
        </View>
        {trailPass.pass && status === "active" && (
          <WirelessCheckIn
            pass={trailPass.pass}
            errorResetVersion={errorResetVersion}
          />
        )}
        {status !== "active" && (
          <View style={styles.notice} accessibilityRole="alert">
            <Icon name="alert-circle-outline" size={20} color={colors.danger} />
            <Text style={styles.noticeText}>{membershipNotices[status]}</Text>
          </View>
        )}
      </Section>
    </Page>
  );
}
const membershipNotices = {
  pending: "Your membership is awaiting approval.",
  expired: "Your membership has expired. Contact a club officer.",
  revoked: "Your membership has been revoked. Contact a club officer.",
};

const styles = StyleSheet.create({
  ticket: { width: "100%", maxWidth: 380, alignSelf: "center" },
  heading: {
    backgroundColor: colors.forest,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 24,
    paddingVertical: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  title: {
    color: colors.paper,
    ...typography.display,
    fontSize: 30,
    lineHeight: 38,
    flexShrink: 1,
  },
  body: {
    backgroundColor: "#fff",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 34,
    paddingBottom: 16,
    gap: 0,
  },
  name: {
    color: colors.forest,
    fontFamily: fonts.editorial,
    fontSize: 28,
    lineHeight: 28,
    includeFontPadding: false,
    textAlign: "center",
    width: "100%",
  },
  // Explicit dimensions avoid a taller native image box adding space above the QR.
  qr: { backgroundColor: "#fff" },
  stub: {
    backgroundColor: "#fff",
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 22,
    gap: 8,
  },
  number: {
    color: colors.forest,
    fontSize: 13,
    lineHeight: 20,
    letterSpacing: 1,
    fontWeight: "600",
    textAlign: "center",
  },
  perforation: {
    position: "absolute",
    top: 0,
    left: 18,
    right: 18,
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
  },
  notch: {
    position: "absolute",
    top: -9,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.paper,
  },
  leftNotch: { left: -9 },
  rightNotch: { right: -9 },
  expiry: {
    color: colors.muted,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
  },
  notice: {
    width: "100%",
    maxWidth: 380,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  noticeText: { color: colors.danger, fontSize: 14, lineHeight: 20, flex: 1 },
});
