import { useState } from "react";
import { Pressable, Text } from "react-native";
import { router } from "expo-router";
import type { ClubEvent } from "../domain/club";
import { cancelEvent, eventAudience } from "../data/events";
import { useAction, ErrorText } from "./forms";
import { EventConfirmation } from "./event-confirmation";
export function CancelEvent({
  event,
  disabled,
}: {
  event: ClubEvent;
  disabled: boolean;
}) {
  const [count, setCount] = useState<number | null>(null);
  const action = useAction();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={disabled || action.busy}
        style={{ minHeight: 44, alignSelf: "center", justifyContent: "center" }}
        onPress={() =>
          void action.run(async () =>
            setCount(await eventAudience(event.id, "cancel")),
          )
        }
      >
        <Text style={{ color: "#a8382c", fontSize: 15, fontWeight: "600" }}>
          Cancel event
        </Text>
      </Pressable>
      {count === null && <ErrorText message={action.error} />}
      <EventConfirmation
        visible={count !== null}
        title="Cancel event?"
        message={`Cancel “${event.title}” and notify up to ${count ?? 0} people?`}
        confirmLabel="Cancel event"
        destructive
        busy={action.busy}
        error={action.error}
        onClose={() => setCount(null)}
        onConfirm={() =>
          void action.run(async () => {
            await cancelEvent(event);
            setCount(null);
            router.dismissTo({
              pathname: "/events/[id]",
              params: { id: event.id },
            });
          })
        }
      />
    </>
  );
}
