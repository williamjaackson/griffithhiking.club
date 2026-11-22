import { useCallback, useState } from "react";
import { Linking, Text } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Body, Button, Page, Section } from "../components/ui";
import { ErrorText, useAction } from "../components/forms";
import { useClub } from "../data/club-provider";
import { database } from "../data/supabase";
import { colors } from "../theme";

export default function Safety() {
  const { member, account } = useClub();
  const [blocked, setBlocked] = useState<{ id: string; name: string }[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const action = useAction();
  const viewer = account?.eligible ? member?.id : null;
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setBlocked([]);
      setLoadError(null);
      if (viewer)
        void (async () => {
          const { data, error } = await database().rpc("my_dm_blocks");
          if (active) {
            setBlocked(data ?? []);
            setLoadError(error?.message ?? null);
          }
        })();
      return () => {
        active = false;
      };
    }, [viewer]),
  );
  return (
    <Page detail>
      <Section>
        <Body>
          Share photos you have permission to post. Threats, harassment, hate,
          sexual or graphic material, and sharing someone’s private information
          are grounds for removal or suspension.
        </Body>
        <Body>
          Hold a chat message or open a photo’s menu to report it. Club admins
          review reports and new photos, including photos sent in direct
          messages.
        </Body>
      </Section>
      <Section>
        <Body>
          For help or to appeal a decision, message @griffithhikingclub on
          Instagram.
        </Body>
        <Button
          secondary
          onPress={() =>
            void action.run(() =>
              Linking.openURL("https://www.instagram.com/griffithhikingclub/"),
            )
          }
        >
          Contact the club
        </Button>
      </Section>
      {viewer && member?.isOfficer && (
        <Section>
          <Button onPress={() => router.push("/admin/moderation")}>
            Review content
          </Button>
        </Section>
      )}
      {!!blocked.length && (
        <Section>
          <Text style={{ fontWeight: "600", color: colors.ink }}>
            Blocked direct messages
          </Text>
          {blocked.map((person) => (
            <Button
              key={person.id}
              secondary
              disabled={action.busy}
              onPress={() =>
                void action.run(async () => {
                  const { error } = await database().rpc("dm_block", {
                    target: person.id,
                    blocked: false,
                  });
                  if (error) throw error;
                  setBlocked((rows) => rows.filter((r) => r.id !== person.id));
                })
              }
            >
              Unblock {person.name}
            </Button>
          ))}
        </Section>
      )}
      <ErrorText message={action.error ?? loadError} />
    </Page>
  );
}
