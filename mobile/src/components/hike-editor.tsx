import { CancelEvent } from "./cancel-event";
import { EventConfirmation } from "./event-confirmation";
import { eventNotificationChange } from "../domain/notifications";
import { canEditEvents } from "../domain/member-role";
import { OrganiserPicker } from "./organiser-picker";
import { DeleteHike } from "./delete-hike";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, Stack } from "expo-router";
import { useClub } from "../data/club-provider";
import { saveEvent, eventAudience } from "../data/events";
import { Button, Icon, Page, Section } from "../components/ui";
import { ErrorText, Field, SaveButton, useAction } from "../components/forms";
import { DifficultyRating } from "../components/difficulty-rating";
import { registrationLabels } from "../components/registration-label";
import {
  difficulties,
  difficultyLabels,
  type Difficulty,
  type ClubEvent,
  type EventInput,
} from "../domain/club";
import { hikeInput, hikeForm, type HikeForm } from "../domain/hike-form";
import { colors } from "../theme";

export function HikeEditor({ event }: { event?: ClubEvent }) {
  const { member } = useClub();
  const action = useAction();
  // Keep the loaded version attached to this draft for optimistic concurrency.
  const [original] = useState(event);
  const [confirmation, setConfirmation] = useState<{
    input: EventInput;
    publish: boolean;
    count: number;
  } | null>(null);
  const [form, setForm] = useState<HikeForm>(() => ({
    ...hikeForm(original),
    organiser: original ? original.organiser : member,
  }));
  const [showEndDate, setShowEndDate] = useState(Boolean(original?.end));
  const [choosingDifficulty, setChoosingDifficulty] = useState(false);
  const set = <K extends keyof HikeForm>(key: K, value: HikeForm[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));
  function selectDifficulty(value: Difficulty) {
    set("difficulty", value);
    setChoosingDifficulty(false);
  }
  async function save(
    publish = false,
    input = hikeInput(form, undefined, original),
  ) {
    const savedId = await saveEvent(input, original, publish);
    if (publish)
      router.dismissTo({ pathname: "/events/[id]", params: { id: savedId } });
    else if (!original) router.dismissTo("/admin/drafts");
    else if (router.canGoBack()) router.back();
    else router.replace("/admin/drafts");
  }
  async function prepareSave(publish = false) {
    const input = hikeInput(form, undefined, original);
    const change = eventNotificationChange(input, original);
    if (original && (publish || change.changed)) {
      const count = await eventAudience(
        original.id,
        publish ? "publish" : "change",
        change.includePending,
      );
      setConfirmation({ input, publish, count });
    } else await save(publish, input);
  }
  if (!canEditEvents(member)) return null;
  return (
    <Page
      detail
      footer={
        <View style={{ gap: 10 }}>
          <ErrorText message={action.error} />
          {original && !original.published && member?.isOfficer && (
            <Button
              disabled={action.busy}
              onPress={() => void action.run(() => prepareSave(true))}
            >
              {action.busy ? "Please wait…" : "Publish event"}
            </Button>
          )}
          {original && !original.published && member?.isOfficer ? (
            <Button
              secondary
              disabled={action.busy}
              onPress={() => void action.run(() => prepareSave())}
            >
              Save draft
            </Button>
          ) : (
            <SaveButton
              busy={action.busy}
              title={original?.published ? "Save changes" : "Save draft"}
              onPress={() => void action.run(() => prepareSave())}
            />
          )}
        </View>
      }
    >
      <Stack.Screen
        options={{
          title: original
            ? original.published
              ? "Edit event"
              : "Edit draft"
            : "Create event",
        }}
      />
      <Section>
        <Field
          label="Event name"
          value={form.title}
          onChangeText={(value) => set("title", value)}
          maxLength={160}
          editable={!action.busy}
        />
        <OrganiserPicker
          value={form.organiser}
          disabled={action.busy}
          onChange={(organiser) => set("organiser", organiser)}
        />
        <Field
          label={showEndDate ? "Start date" : "Date"}
          placeholder="DD/MM/YYYY"
          value={form.date}
          onChangeText={(value) => set("date", value)}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          editable={!action.busy}
        />
        {showEndDate ? (
          <View style={{ gap: 8 }}>
            <Field
              label="End date"
              placeholder="DD/MM/YYYY"
              value={form.endDate}
              onChangeText={(value) => set("endDate", value)}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              editable={!action.busy}
            />
            <Pressable
              disabled={action.busy}
              onPress={() => {
                set("endDate", "");
                setShowEndDate(false);
              }}
              style={styles.dateLink}
            >
              <Text style={styles.dateLinkText}>Remove end date</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            disabled={action.busy}
            onPress={() => setShowEndDate(true)}
            style={styles.dateLink}
          >
            <Icon name="add" size={18} color={colors.olive} />
            <Text style={styles.dateLinkText}>Add end date</Text>
          </Pressable>
        )}
        <Field
          label="Location"
          placeholder="Venue, park or area"
          value={form.place}
          onChangeText={(value) => set("place", value)}
          maxLength={200}
          editable={!action.busy}
        />
        <Field
          label="Distance (km)"
          placeholder="8.5"
          value={form.distance}
          onChangeText={(value) => set("distance", value)}
          keyboardType="decimal-pad"
          maxLength={10}
          editable={!action.busy}
        />
        <View style={{ gap: 8 }}>
          <Text style={styles.label}>Difficulty</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              form.difficulty
                ? `Difficulty: ${difficultyLabels[form.difficulty]}`
                : "Add difficulty"
            }
            accessibilityState={{
              expanded: choosingDifficulty,
              disabled: action.busy,
            }}
            disabled={action.busy}
            onPress={() => setChoosingDifficulty(!choosingDifficulty)}
            style={styles.select}
          >
            {form.difficulty ? (
              <DifficultyRating level={form.difficulty} showLabel />
            ) : (
              <Text style={styles.placeholder}>Add difficulty</Text>
            )}
            <Icon
              name={choosingDifficulty ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.olive}
            />
          </Pressable>
          {choosingDifficulty && (
            <View style={styles.options}>
              <Pressable
                style={styles.option}
                disabled={action.busy}
                onPress={() => {
                  set("difficulty", null);
                  setChoosingDifficulty(false);
                }}
              >
                <Text style={styles.placeholder}>No difficulty</Text>
              </Pressable>
              {difficulties.map((level) => (
                <Pressable
                  key={level}
                  accessibilityRole="button"
                  accessibilityLabel={difficultyLabels[level]}
                  accessibilityState={{
                    selected: form.difficulty === level,
                    disabled: action.busy,
                  }}
                  disabled={action.busy}
                  onPress={() => selectDifficulty(level)}
                  style={styles.option}
                >
                  <DifficultyRating level={level} showLabel />
                  {form.difficulty === level && (
                    <Icon name="checkmark" size={20} color={colors.olive} />
                  )}
                </Pressable>
              ))}
            </View>
          )}
        </View>
        <View style={{ gap: 8 }}>
          <Text style={styles.label}>Registration</Text>
          <View style={styles.registrationChoices}>
            {(["open", "approval"] as const).map((mode) => (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{
                  checked: form.registrationMode === mode,
                  disabled: action.busy,
                }}
                disabled={action.busy}
                onPress={() => set("registrationMode", mode)}
                style={[
                  styles.registrationChoice,
                  form.registrationMode === mode && styles.selectedChoice,
                ]}
              >
                <Icon
                  name={
                    form.registrationMode === mode
                      ? "radio-button-on"
                      : "radio-button-off"
                  }
                  size={20}
                  color={colors.olive}
                />
                <Text style={styles.choiceText}>
                  {registrationLabels[mode]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Section>
      <Section>
        <View style={styles.meetingHeading}>
          <Icon name="lock-closed-outline" size={17} color={colors.olive} />
          <Text style={styles.meetingTitle}>Meeting details</Text>
        </View>
        <Field
          label="Time"
          placeholder="Meet at 7 am"
          value={form.time}
          onChangeText={(value) => set("time", value)}
          maxLength={200}
          editable={!action.busy}
        />
        <Field
          label="Meeting point"
          placeholder="Paste an Apple or Google Maps link"
          value={form.meetingPoint}
          onChangeText={(value) => set("meetingPoint", value)}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={500}
          editable={!action.busy}
        />
      </Section>
      {original && member?.isOfficer && (
        <Section>
          {original.published && !original.cancelledAt && (
            <CancelEvent event={original} disabled={action.busy} />
          )}
          <DeleteHike event={original} disabled={action.busy} />
        </Section>
      )}
      <EventConfirmation
        visible={confirmation !== null}
        title={confirmation?.publish ? "Publish event?" : "Save event changes?"}
        message={`${confirmation?.publish ? "Publish this event" : "Save these changes"} and notify up to ${confirmation?.count ?? 0} ${confirmation?.publish ? "members" : "people"}?`}
        confirmLabel={confirmation?.publish ? "Publish event" : "Save changes"}
        busy={action.busy}
        error={action.error}
        onClose={() => {
          setConfirmation(null);
          action.clearError();
        }}
        onConfirm={() =>
          void action.run(async () => {
            if (!confirmation) return;
            await save(confirmation.publish, confirmation.input);
            setConfirmation(null);
          })
        }
      />
    </Page>
  );
}
const styles = StyleSheet.create({
  dateLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    alignSelf: "flex-start",
  },
  dateLinkText: { color: colors.olive, fontSize: 14 },
  label: { fontSize: 13, fontWeight: "600", color: colors.ink },
  select: {
    minHeight: 52,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  placeholder: { color: colors.muted, fontSize: 16 },
  options: {
    backgroundColor: colors.card,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
  },
  option: {
    padding: 14,
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  registrationChoices: { gap: 8 },
  registrationChoice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
  },
  selectedChoice: { backgroundColor: colors.pale, borderColor: colors.olive },
  choiceText: { flex: 1, color: colors.forest, fontSize: 15 },
  meetingHeading: { flexDirection: "row", gap: 8, alignItems: "center" },
  meetingTitle: { color: colors.forest, fontSize: 18, fontWeight: "600" },
});
