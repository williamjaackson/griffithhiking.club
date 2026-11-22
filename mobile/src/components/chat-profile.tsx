import { useCallback, useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { database } from "../data/supabase";
import { openDirectChat } from "../data/chats";
import { Button, Icon, Section } from "./ui";
import { ErrorText, useAction } from "./forms";
import { colors } from "../theme";
export function MessageMember({ id }: { id: string }) {
  const [state, setState] = useState<{
    allowed: boolean;
    blocked: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const action = useAction();
  const fetchState = useCallback(async () => {
    const [permission, blocks] = await Promise.all([
      database().rpc("chat_dm_allowed", { target_member: id }),
      database().rpc("my_dm_blocks"),
    ]);
    if (permission.error || blocks.error)
      throw new Error("Could not load messaging settings.");
    return {
      allowed: Boolean(permission.data),
      blocked: !!blocks.data?.some((person) => person.id === id),
    };
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setState(null);
      setError(null);
      void fetchState()
        .then((next) => {
          if (active) setState(next);
        })
        .catch((e: Error) => {
          if (active) setError(e.message);
        });
      return () => {
        active = false;
      };
    }, [fetchState]),
  );
  return (
    <View style={{ alignSelf: "stretch", gap: 8 }}>
      {state?.allowed && (
        <Button
          secondary
          disabled={action.busy}
          onPress={() => void action.run(() => openDirectChat(id))}
        >
          <Icon name="chatbubble-outline" size={17} color={colors.forest} />{" "}
          Message
        </Button>
      )}
      {state && (
        <Button
          secondary
          disabled={action.busy}
          onPress={() =>
            void action.run(async () => {
              const { error } = await database().rpc("dm_block", {
                target: id,
                blocked: !state.blocked,
              });
              if (error) throw error;
              setState(await fetchState());
            })
          }
        >
          {state.blocked ? "Unblock direct messages" : "Block direct messages"}
        </Button>
      )}
      <ErrorText message={action.error ?? error} />
    </View>
  );
}
export function ChatPreference({ disabled }: { disabled?: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const action = useAction();
  useEffect(() => {
    let alive = true;
    void database()
      .rpc("chat_preferences")
      .then(({ data }) => {
        if (alive && data) setOpen(data.openDms);
      });
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Section>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Text
          style={{
            flex: 1,
            color: colors.ink,
            fontSize: 15,
            fontWeight: "500",
          }}
        >
          Allow messages from anyone
        </Text>
        <Switch
          accessibilityLabel="Allow messages from anyone"
          value={open ?? false}
          disabled={disabled || action.busy || open === null}
          trackColor={{ true: colors.olive }}
          onValueChange={(value) =>
            void action.run(async () => {
              const { data, error } = await database().rpc("chat_preferences", {
                open_to_anyone: value,
              });
              if (error) throw error;
              setOpen(data.openDms);
            })
          }
        />
      </View>
      <ErrorText message={action.error} />
    </Section>
  );
}
