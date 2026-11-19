import { Popup as Modal } from "../../components/popup";
import {
  AttendanceMember,
  attendanceTime,
} from "../../components/attendance-member";
import { useDeferredMemberProfile } from "../../components/deferred-member-profile";
import { NothingHere } from "../../components/nothing-here";
import {
  stillOut,
  type AttendanceMode,
  type StoredCheckIn,
  type PreparedHike,
} from "../../domain/checkin";
import { usePageRefresh } from "../../data/use-page-refresh";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useKeepAwake } from "expo-keep-awake";
import { useClub } from "../../data/club-provider";
import {
  recordPass,
  recordCheckOut,
  removeCheckOut,
  removeCheckIn,
  syncCheckIns,
} from "../../data/checkin-store";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { SwipeCheckIn } from "../../components/swipe-checkin";
import { useHikeCheckIn } from "../../data/use-hike-checkin";
import { startNearbyHost } from "../../data/nearby";
import { verifyReceipt } from "../../domain/checkin-credential";
import {
  Body,
  Button,
  Icon,
  LoadingScreen,
  Page,
  Section,
} from "../../components/ui";
import { ErrorText, useAction } from "../../components/forms";
import { MemberAvatar } from "../../components/member-avatar";
import { colors, typography } from "../../theme";
function StayAwake() {
  useKeepAwake();
  return null;
}
export default function CheckInRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { member } = useClub();
  if (!member || !id) return <LoadingScreen />;
  return <CheckIn key={`${member.id}:${id}`} owner={member.id} eventId={id} />;
}
function CheckIn({ owner, eventId }: { owner: string; eventId: string }) {
  const { member: ownMember } = useClub();
  const {
    snapshot,
    records,
    departures,
    offline,
    loading,
    error,
    ready,
    getSnapshot,
    refresh,
  } = useHikeCheckIn(owner, eventId);
  const [hosting, setHosting] = useState(false);
  const [mode, setMode] = useState<AttendanceMode>("check-in");
  const modeRef = useRef<AttendanceMode>("check-in");
  const [showReturned, setShowReturned] = useState(false);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [paused, setPaused] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [result, setResult] = useState<{
    duplicate: boolean;
    mode: AttendanceMode;
    member: PreparedHike["members"][number];
  } | null>(null);
  const action = useAction();
  const [managing, setManaging] = useState<string | null>(null);
  const profile = useDeferredMemberProfile();
  const page = usePageRefresh([refresh], { onStart: action.clearError });
  const scanLock = useRef(false);
  const openSwipe = useRef<SwipeableMethods | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const active = useRef(false);
  useFocusEffect(
    useCallback(() => {
      active.current = true;
      setFocused(true);
      setPaused(false);
      setManaging(null);
      scanLock.current = false;
      return () => {
        openSwipe.current?.close();
        openSwipe.current = null;
        active.current = false;
        stop.current?.();
        stop.current = null;
        setHosting(false);
        setFocused(false);
        setResult(null);
      };
    }, [setPaused, setResult, setManaging]),
  );
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      if (state !== "active") {
        stop.current?.();
        stop.current = null;
        setHosting(false);
      }
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!ready) {
      stop.current?.();
      stop.current = null;
      // Mirror the native advertiser being stopped when authority expires.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHosting(false);
    }
  }, [ready]);
  const checked = records
    .filter((record) => record.status !== "rejected")
    .sort((a, b) => b.receipt.at - a.receipt.at);
  const waiting = stillOut(checked, departures);
  const returned = departures
    .filter((r) => r.status !== "rejected")
    .filter((out) => !waiting.some((r) => r.memberId === out.memberId));
  const shown = mode === "check-out" ? waiting : checked;
  const rejected = [...records, ...departures].filter(
    (record) => record.status === "rejected",
  );
  const selectedIn = checked.find((r) => r.memberId === managing);
  const selectedOut = returned.find((r) => r.memberId === managing);
  const selectedMember =
    snapshot?.members.find((m) => m.id === managing) ??
    (managing === owner ? ownMember : null);
  const showMember = (record: StoredCheckIn) => ({
    id: record.memberId,
    name:
      (record.memberId === owner
        ? ownMember?.name
        : snapshot?.members.find((m) => m.id === record.memberId)?.name) ??
      "Member",
    avatarSeed:
      record.avatarSeed ??
      snapshot?.members.find((m) => m.id === record.memberId)?.avatarSeed ??
      null,
    role:
      record.avatarRole ??
      snapshot?.members.find((m) => m.id === record.memberId)?.role ??
      "default",
    isOfficer:
      (record.avatarRole ??
        snapshot?.members.find((m) => m.id === record.memberId)?.role) ===
      "admin",
  });
  const camera =
    focused && foreground && permission?.granted && !paused && !managing;
  const closeResult = () => {
    setResult(null);
    scanLock.current = false;
  };
  return (
    <Page
      detail
      refreshing={page.refreshing}
      onRefresh={() => void page.refresh()}
    >
      <Stack.Screen
        options={{ title: mode === "check-out" ? "Check-out" : "Check-in" }}
      />
      {(hosting || camera) && <StayAwake />}
      <Section style={styles.scannerSection}>
        <View style={styles.modes}>
          {(["check-in", "check-out"] as const).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{
                selected: mode === value,
                disabled: action.busy,
              }}
              disabled={action.busy}
              onPress={() => {
                if (mode === value) return;
                stop.current?.();
                stop.current = null;
                setHosting(false);
                openSwipe.current?.close();
                openSwipe.current = null;
                modeRef.current = value;
                setMode(value);
                setPaused(false);
                setShowReturned(false);
                action.clearError();
              }}
              style={({ pressed }) => [
                styles.mode,
                mode === value && styles.modeSelected,
                pressed && styles.modePressed,
              ]}
            >
              <Text
                style={[
                  styles.modeText,
                  mode === value && styles.modeTextSelected,
                ]}
              >
                {value === "check-in" ? "Check-in" : "Check-out"}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.scanner}>
          {camera && (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onMountError={() => {
                setPaused(true);
                void action.run(async () => {
                  throw new Error(
                    "Camera unavailable. Try opening the scanner again.",
                  );
                });
              }}
              onBarcodeScanned={({ data }) => {
                if (
                  !ready ||
                  scanLock.current ||
                  action.busy ||
                  !active.current
                )
                  return;
                scanLock.current = true;
                void action.run(async () => {
                  try {
                    const current = getSnapshot();
                    const scanningMode = modeRef.current;
                    const receipt = await (
                      scanningMode === "check-out" ? recordCheckOut : recordPass
                    )(owner, current, data, "qr");
                    const verified = verifyReceipt(receipt, current.keys);
                    const attendee =
                      current.members.find(
                        (candidate) => candidate.id === verified.pass.sub,
                      ) ?? (verified.pass.sub === owner ? ownMember : null);
                    const displayMember: PreparedHike["members"][number] =
                      attendee ?? {
                        id: verified.pass.sub,
                        name: "Member",
                        number: "",
                        avatarSeed: verified.pass.av ?? null,
                        role: verified.pass.role ?? "default",
                        isOfficer: verified.pass.role === "admin",
                      };
                    if (active.current)
                      setResult({
                        mode: scanningMode,
                        member: {
                          ...displayMember,
                          avatarSeed:
                            verified.pass.av ?? displayMember.avatarSeed,
                          ...(verified.pass.role === undefined
                            ? {}
                            : {
                                role: verified.pass.role,
                                isOfficer: verified.pass.role === "admin",
                              }),
                        },
                        duplicate: (scanningMode === "check-out"
                          ? returned
                          : checked
                        ).some(
                          (record) => record.memberId === displayMember.id,
                        ),
                      });
                    void syncCheckIns(owner).catch(() => {});
                  } catch (cause) {
                    setPaused(true);
                    scanLock.current = false;
                    throw cause;
                  }
                });
              }}
            />
          )}
          <View pointerEvents="none" style={styles.guide}>
            <View style={[styles.corner, styles.topLeft]} />
            <View style={[styles.corner, styles.topRight]} />
            <View style={[styles.corner, styles.bottomLeft]} />
            <View style={[styles.corner, styles.bottomRight]} />
          </View>
          {(!camera || loading) && (
            <View style={styles.scannerPrompt}>
              {loading ? (
                <ActivityIndicator
                  color="#fff"
                  size="large"
                  accessibilityLabel="Loading check-in"
                />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={action.busy}
                  onPress={() =>
                    void action.run(async () => {
                      if (!permission?.granted) {
                        if (permission && !permission.canAskAgain) {
                          await Linking.openSettings();
                          return;
                        }
                        const allowed = await requestPermission();
                        if (!allowed.granted)
                          throw new Error(
                            "Allow camera access to scan trail passes.",
                          );
                      }
                      scanLock.current = false;
                      setPaused(false);
                    })
                  }
                  style={({ pressed }) => [
                    styles.scanButton,
                    pressed && { opacity: 0.65 },
                  ]}
                >
                  <Icon name="scan-outline" size={27} color="#fff" />
                  <Text style={styles.scanLabel}>Scan QR code</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        <View style={styles.identity}>
          <Text style={styles.heading}>
            {snapshot?.event.title ?? "Check-in"}
          </Text>
          {snapshot && (
            <Text style={styles.registered}>
              {snapshot.members.length} registered
            </Text>
          )}
        </View>
        <ErrorText message={error || action.error} />
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={`Nearby ${mode}`}
          accessibilityState={{
            checked: hosting,
            disabled: action.busy || !ready,
            busy: action.busy,
          }}
          disabled={action.busy || !ready}
          onPress={() =>
            void action.run(async () => {
              if (hosting) {
                stop.current?.();
                stop.current = null;
                setHosting(false);
                return;
              }
              const cleanup = await startNearbyHost(
                owner,
                getSnapshot(),
                undefined,
                getSnapshot,
                () => modeRef.current,
              );
              if (!active.current || AppState.currentState !== "active") {
                cleanup();
                return;
              }
              stop.current = cleanup;
              setHosting(true);
            })
          }
          style={({ pressed }) => [
            styles.nearby,
            hosting && styles.nearbyOpen,
            (pressed || !ready) && { opacity: 0.55 },
          ]}
        >
          <View style={styles.nearbyLabel}>
            <Icon
              name="bluetooth"
              size={23}
              color={hosting ? "#fff" : colors.olive}
            />
            <Text style={[styles.nearbyText, hosting && styles.white]}>
              Nearby {mode}
            </Text>
          </View>
          <View style={styles.nearbyLabel}>
            {action.busy ? (
              <ActivityIndicator color={hosting ? "#fff" : colors.olive} />
            ) : (
              <>
                <Text style={[styles.stateLabel, hosting && styles.white]}>
                  {hosting ? "Open" : "Closed"}
                </Text>
                <View style={[styles.toggle, hosting && styles.toggleOn]}>
                  <View
                    style={[
                      styles.toggleThumb,
                      hosting && styles.toggleThumbOn,
                    ]}
                  />
                </View>
              </>
            )}
          </View>
        </Pressable>
      </Section>
      <Section style={styles.attendance}>
        <View style={styles.listHeading}>
          <Text style={styles.listTitle}>
            {mode === "check-out" ? "Still out" : "Checked in"}
          </Text>
          <Text style={styles.listCount}>{shown.length}</Text>
        </View>
        {!loading &&
          !shown.length &&
          (mode !== "check-out" || ready) &&
          (mode === "check-out" ? (
            <View style={styles.allReturned}>
              <Icon
                name="checkmark-circle-outline"
                size={32}
                color={colors.olive}
              />
              <Text style={styles.returnedText}>
                {offline
                  ? "Everyone on this phone’s list is back."
                  : "Everyone’s back."}
              </Text>
            </View>
          ) : (
            <NothingHere />
          ))}
        {shown.map((record) => {
          const attendee: PreparedHike["members"][number] | null =
            record.memberId === owner
              ? ownMember
              : (snapshot?.members.find(
                  (candidate) => candidate.id === record.memberId,
                ) ?? {
                  id: record.memberId,
                  name: "Member",
                  number: "",
                  avatarSeed: record.avatarSeed ?? null,
                  role: record.avatarRole ?? "default",
                  isOfficer: record.avatarRole === "admin",
                });
          return (
            <SwipeCheckIn
              key={record.memberId}
              name={attendee?.name ?? "Member"}
              onSwipeStart={(row) => {
                if (openSwipe.current !== row) openSwipe.current?.close();
                openSwipe.current = row;
              }}
              disabled={!ready || action.busy || mode === "check-out"}
              onDelete={() =>
                void action.run(async () => {
                  await removeCheckIn(owner, getSnapshot(), record);
                  void syncCheckIns(owner).catch(() => {});
                })
              }
            >
              <AttendanceMember
                member={showMember(record)}
                checkin={record}
                checkout={returned.find((r) => r.memberId === record.memberId)}
                disabled={!ready || action.busy}
                onManage={() => {
                  action.clearError();
                  setManaging(record.memberId);
                }}
              />
            </SwipeCheckIn>
          );
        })}
        {mode === "check-out" && returned.length > 0 && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showReturned }}
              onPress={() => setShowReturned(!showReturned)}
              style={styles.returnedHeading}
            >
              <Text style={styles.returnedText}>
                Checked out · {returned.length}
              </Text>
              <Icon
                name={showReturned ? "chevron-up" : "chevron-down"}
                size={18}
                color={colors.muted}
              />
            </Pressable>
            {showReturned &&
              returned.map((record) => (
                <AttendanceMember
                  key={record.memberId}
                  member={showMember(record)}
                  checkin={checked.find((r) => r.memberId === record.memberId)}
                  checkout={record}
                  disabled={!ready || action.busy}
                  onManage={() => {
                    action.clearError();
                    setManaging(record.memberId);
                  }}
                />
              ))}
          </>
        )}
        {rejected.map((record) => (
          <ErrorText
            key={record.receipt.id}
            message={record.error ?? "A check-in needs review."}
          />
        ))}
      </Section>
      <Modal
        visible={Boolean(managing)}
        transparent
        onRequestClose={() => {
          if (!action.busy) setManaging(null);
        }}
        onDismiss={profile.onDismiss}
      >
        <View style={styles.scrim}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close attendance options"
            disabled={action.busy}
            onPress={() => setManaging(null)}
          />
          <View style={styles.dialog} accessibilityViewIsModal>
            <Text style={styles.heading}>
              {selectedMember?.name ?? "Attendance"}
            </Text>
            <View style={styles.attendanceTimes}>
              {selectedIn && (
                <View style={styles.attendanceTimeRow}>
                  <Text style={styles.attendanceTimeLabel}>Checked in</Text>
                  <Text style={styles.attendanceTimeValue}>
                    {attendanceTime(selectedIn.receipt.at)}
                  </Text>
                </View>
              )}
              {selectedOut && (
                <View style={styles.attendanceTimeRow}>
                  <Text style={styles.attendanceTimeLabel}>Checked out</Text>
                  <Text style={styles.attendanceTimeValue}>
                    {attendanceTime(selectedOut.receipt.at)}
                  </Text>
                </View>
              )}
            </View>
            <ErrorText message={action.error} />
            {selectedOut ? (
              <Button
                destructive
                disabled={action.busy || !ready}
                onPress={() =>
                  void action.run(async () => {
                    await removeCheckOut(owner, getSnapshot(), selectedOut);
                    setManaging(null);
                    void syncCheckIns(owner).catch(() => {});
                  })
                }
              >
                Remove check-out
              </Button>
            ) : (
              selectedIn && (
                <Button
                  disabled={action.busy || !ready}
                  onPress={() =>
                    void action.run(async () => {
                      await recordCheckOut(
                        owner,
                        getSnapshot(),
                        selectedIn.receipt.pass,
                        "manual",
                      );
                      setManaging(null);
                      void syncCheckIns(owner).catch(() => {});
                    })
                  }
                >
                  Mark as checked out
                </Button>
              )
            )}
            {selectedIn && (
              <Button
                destructive
                disabled={action.busy || !ready}
                onPress={() =>
                  void action.run(async () => {
                    await removeCheckIn(owner, getSnapshot(), selectedIn);
                    setManaging(null);
                    void syncCheckIns(owner).catch(() => {});
                  })
                }
              >
                Remove check-in
              </Button>
            )}
            <Button
              secondary
              disabled={action.busy}
              onPress={() => setManaging(null)}
            >
              Cancel
            </Button>
          </View>
        </View>
      </Modal>
      <Modal
        onDismiss={profile.onDismiss}
        visible={Boolean(result)}
        transparent
        onRequestClose={closeResult}
      >
        <View style={styles.scrim}>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close popup"
            onPress={closeResult}
          />
          <View style={styles.dialog} accessibilityViewIsModal>
            {result && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View ${result.member.name}’s profile`}
                onPress={() => profile.open(result.member, closeResult)}
              >
                <MemberAvatar member={result.member} size={64} />
              </Pressable>
            )}
            <Text style={styles.heading}>
              {result?.mode === "check-out"
                ? result.duplicate
                  ? "Already checked out"
                  : "Checked out"
                : result?.duplicate
                  ? "Already checked in"
                  : "Checked in"}
            </Text>
            <Pressable
              onPress={() => result && profile.open(result.member, closeResult)}
            >
              <Body>{result?.member.name}</Body>
            </Pressable>
            <Button onPress={closeResult}>Scan next</Button>
          </View>
        </View>
      </Modal>
    </Page>
  );
}
const styles = StyleSheet.create({
  modes: {
    flexDirection: "row",
    backgroundColor: colors.border,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  mode: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modeSelected: { backgroundColor: colors.card },
  modePressed: { opacity: 0.65 },
  modeText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "500",
    color: colors.muted,
  },
  modeTextSelected: { color: colors.forest, fontWeight: "700" },
  allReturned: { alignItems: "center", gap: 10, paddingVertical: 28 },
  returnedHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 20,
    marginTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  returnedText: { fontSize: 14, color: colors.muted },
  returnedTime: { fontSize: 12, color: colors.muted },
  selfOut: {
    minHeight: 44,
    paddingLeft: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  selfOutText: { color: colors.olive, fontWeight: "600", fontSize: 13 },
  scannerSection: { gap: 20 },
  scanner: {
    width: "100%",
    aspectRatio: 1.18,
    maxHeight: 360,
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: colors.forest,
    justifyContent: "center",
    alignItems: "center",
  },
  guide: { position: "absolute", width: "66%", aspectRatio: 1 },
  corner: { position: "absolute", width: 30, height: 30, borderColor: "#fff" },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: 14,
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: 14,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: 14,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: 14,
  },
  scannerPrompt: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  scanButton: {
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    minWidth: 150,
    minHeight: 90,
  },
  scanLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  identity: { gap: 5 },
  heading: {
    ...typography.display,
    fontSize: 28,
    lineHeight: 36,
    color: colors.forest,
  },
  registered: { fontSize: 14, color: colors.muted },
  nearby: {
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: "#fff",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  nearbyOpen: { backgroundColor: colors.olive },
  nearbyLabel: { flexDirection: "row", alignItems: "center", gap: 8 },
  nearbyText: { color: colors.forest, fontSize: 15, fontWeight: "600" },
  stateLabel: { color: colors.muted, fontSize: 13 },
  white: { color: "#fff" },
  toggle: {
    width: 34,
    height: 22,
    padding: 3,
    borderRadius: 11,
    backgroundColor: colors.border,
  },
  toggleOn: { backgroundColor: colors.paper },
  toggleThumb: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#fff",
  },
  toggleThumbOn: { alignSelf: "flex-end", backgroundColor: colors.olive },
  attendance: { marginTop: 6, gap: 0 },
  listHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  listTitle: {
    ...typography.display,
    fontSize: 24,
    lineHeight: 32,
    color: colors.forest,
  },
  listCount: { fontSize: 18, fontWeight: "600", color: colors.olive },
  member: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
  },
  name: { flex: 1, fontSize: 16, color: colors.ink },
  scrim: {
    flex: 1,
    backgroundColor: colors.scrim,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  attendanceTimes: { gap: 4 },
  attendanceTimeRow: { flexDirection: "row", gap: 12, alignItems: "baseline" },
  attendanceTimeLabel: {
    width: 82,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 21,
  },
  attendanceTimeValue: {
    flex: 1,
    color: colors.ink,
    fontSize: 13,
    lineHeight: 21,
    fontVariant: ["tabular-nums"],
  },
  dialog: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.paper,
    padding: 24,
    borderRadius: 20,
    gap: 16,
  },
});
