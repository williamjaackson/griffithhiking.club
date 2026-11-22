import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { database } from "../data/supabase";
import { reportReasons, type ReportKind } from "../domain/moderation";
import { colors } from "../theme";
import { ErrorText, useAction } from "./forms";
import { Popup } from "./popup";
import { Body, Button, Icon } from "./ui";

function ReportOptions({
  kind,
  id,
  onClose,
}: {
  kind: ReportKind;
  id: string;
  onClose: () => void;
}) {
  const [sent, setSent] = useState(false);
  const action = useAction();
  if (sent)
    return (
      <View style={{ gap: 8 }}>
        <Body>Your report was sent to club admins.</Body>
        <Button onPress={onClose}>Done</Button>
      </View>
    );
  return (
    <View style={{ gap: 4 }}>
      <Body>What would you like to report?</Body>
      {reportReasons.map((reason) => (
        <Pressable
          key={reason}
          accessibilityRole="button"
          disabled={action.busy}
          style={{ minHeight: 44, justifyContent: "center" }}
          onPress={() =>
            void action.run(async () => {
              const { error } = await database().rpc("report_content", {
                content_kind: kind,
                target: id,
                reason,
              });
              if (error) throw error;
              setSent(true);
            })
          }
        >
          <Text style={{ color: colors.forest, fontSize: 16 }}>{reason}</Text>
        </Pressable>
      ))}
      <ErrorText message={action.error} />
      <Button secondary disabled={action.busy} onPress={onClose}>
        Back
      </Button>
    </View>
  );
}

export function SafetyLink({
  onPress,
  label = "Safety and contact",
}: {
  onPress: () => void;
  label?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        minHeight: 44,
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        gap: 8,
      }}
    >
      <Icon name="shield-outline" size={18} color={colors.forest} />
      <Text style={{ fontWeight: "600", color: colors.forest }}>{label}</Text>
    </Pressable>
  );
}

export function ReportDialog({
  id,
  kind,
  onClose,
}: {
  id: string | null;
  kind: ReportKind;
  onClose: () => void;
}) {
  return (
    <Popup transparent visible={!!id} onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          padding: 20,
          backgroundColor: colors.scrim,
        }}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close report"
        />
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 400,
            maxHeight: "90%",
            backgroundColor: colors.paper,
            borderRadius: 16,
            padding: 18,
          }}
        >
          <ScrollView>
            {id && (
              <ReportOptions key={id} id={id} kind={kind} onClose={onClose} />
            )}
          </ScrollView>
        </View>
      </View>
    </Popup>
  );
}
