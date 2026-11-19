import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { Image } from "expo-image";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Body, Button, Page, Section } from "../../components/ui";
import { ErrorText, useAction } from "../../components/forms";
import { EventConfirmation } from "../../components/event-confirmation";
import { database } from "../../data/supabase";
import { useClub } from "../../data/club-provider";
import type {
  ModerationDecision,
  ModerationQueue,
  ReviewCase,
  ReviewMedia,
} from "../../domain/moderation";
import { colors } from "../../theme";

function Evidence({
  media,
  onLoaded,
}: {
  media: ReviewMedia;
  onLoaded: () => void;
}) {
  const [urls, setUrls] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const seen = useRef(new Set<number>());
  useEffect(() => {
    let alive = true;
    seen.current.clear();
    void (async () => {
      const { data, error } = await database()
        .storage.from(media.bucket)
        .createSignedUrls([media.original, media.preview], 300);
      if (
        error ||
        !data ||
        data.length !== 2 ||
        data.some((row) => !row.signedUrl)
      )
        throw new Error("Could not load this photo.");
      if (alive)
        setUrls(data.flatMap((row) => (row.signedUrl ? [row.signedUrl] : [])));
    })().catch(() => {
      if (alive) setError("Could not load this photo.");
    });
    return () => {
      alive = false;
    };
  }, [attempt, media.bucket, media.original, media.preview]);
  return (
    <View style={{ gap: 6 }}>
      {!urls.length && !error && <ActivityIndicator />}
      {urls.map((url, i) => (
        <View key={url}>
          <Text style={styles.meta}>{i === 0 ? "Original" : "Thumbnail"}</Text>
          <Image
            source={{ uri: url }}
            contentFit="contain"
            cachePolicy="none"
            style={{
              height: i === 0 ? 280 : 100,
              backgroundColor: colors.pale,
            }}
            onLoad={() => {
              seen.current.add(i);
              if (seen.current.size === 2) onLoaded();
            }}
            onError={() => setError("Could not display this image.")}
          />
        </View>
      ))}
      <ErrorText message={error} />
      {error && (
        <Button
          secondary
          onPress={() => {
            setError(null);
            setUrls([]);
            setAttempt((n) => n + 1);
          }}
        >
          Retry image
        </Button>
      )}
    </View>
  );
}

function CaseReview({
  item,
  busy,
  decide,
}: {
  item: ReviewCase;
  busy: boolean;
  decide: (action: ModerationDecision) => void;
}) {
  const upload = item.kind === "chat_upload" || item.kind === "gallery_upload";
  const [loaded, setLoaded] = useState<string[]>([]);
  return (
    <View style={styles.details}>
      {!!item.excerpt && <Body>{item.excerpt}</Body>}
      {item.media.map((media) => (
        <Evidence
          key={media.original}
          media={media}
          onLoaded={() =>
            setLoaded((values) =>
              values.includes(media.original)
                ? values
                : [...values, media.original],
            )
          }
        />
      ))}
      <Button
        disabled={
          busy ||
          (upload &&
            (!item.media.length || loaded.length !== item.media.length))
        }
        onPress={() => decide(upload ? "approve" : "dismiss")}
      >
        {upload ? "Approve photo" : "Dismiss report"}
      </Button>
      <Button secondary disabled={busy} onPress={() => decide("remove")}>
        Remove {item.kind === "message" ? "message" : "photo"}
      </Button>
      <Button destructive disabled={busy} onPress={() => decide("suspend")}>
        Remove and suspend member
      </Button>
    </View>
  );
}

export default function Moderation() {
  const admin = useClub().member?.isOfficer;
  const [queue, setQueue] = useState<ModerationQueue | null>(null),
    [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null),
    [refreshing, setRefreshing] = useState(false);
  const [confirm, setConfirm] = useState<{
    item: ReviewCase;
    action: "suspend" | "remove";
  } | null>(null);
  const action = useAction();
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (!admin) return;
    const current = ++sequence.current;
    setRefreshing(true);
    const { data, error } = await database().rpc("moderation_queue");
    if (current !== sequence.current) return;
    setLoadError(error?.message ?? null);
    setQueue(error ? null : data);
    setRefreshing(false);
  }, [admin]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        sequence.current++;
        setQueue(null);
        setSelected(null);
        setConfirm(null);
      };
    }, [refresh]),
  );
  const resolve = (item: ReviewCase, decision: ModerationDecision) =>
    void action.run(async () => {
      const { error } = await database().rpc("moderation_decide", {
        case_id: item.id,
        action: decision,
      });
      if (error) throw error;
      setSelected(null);
      setConfirm(null);
      await refresh();
    });
  if (!admin) return null;
  return (
    <Page detail refreshing={refreshing} onRefresh={() => void refresh()}>
      <ErrorText message={loadError ?? (!confirm ? action.error : null)} />
      {!queue &&
        (loadError ? (
          <Button secondary onPress={() => void refresh()}>
            Retry
          </Button>
        ) : (
          <ActivityIndicator />
        ))}
      {queue && !queue.items.length && (
        <Section>
          <Body>All caught up.</Body>
        </Section>
      )}
      {queue?.items.map((item) => (
        <Section key={item.id} style={styles.card}>
          <Text style={styles.meta}>
            {item.kind === "message"
              ? "Reported message"
              : item.kind === "gallery"
                ? "Reported album photo"
                : "Photo for review"}{" "}
            · {new Date(item.createdAt).toLocaleDateString("en-AU")}
          </Text>
          <Text style={styles.title}>{item.reason}</Text>
          <Body>{item.author ?? "Deleted member"}</Body>
          {selected === item.id ? (
            <CaseReview
              item={item}
              busy={action.busy}
              decide={(decision) => {
                if (decision === "suspend" || decision === "remove") {
                  action.clearError();
                  setConfirm({ item, action: decision });
                } else resolve(item, decision);
              }}
            />
          ) : (
            <Button secondary onPress={() => setSelected(item.id)}>
              Review
            </Button>
          )}
        </Section>
      ))}
      {!!queue?.suspensions.length && (
        <Section>
          <Text style={styles.title}>Suspended members</Text>
          {queue.suspensions.map((row) => (
            <Button
              key={row.id}
              secondary
              disabled={action.busy}
              onPress={() =>
                void action.run(async () => {
                  const { error } = await database().rpc("moderation_restore", {
                    suspension: row.id,
                  });
                  if (error) throw error;
                  await refresh();
                })
              }
            >
              Restore access for {row.name}
            </Button>
          ))}
        </Section>
      )}
      <EventConfirmation
        visible={!!confirm}
        title={
          confirm?.action === "suspend"
            ? "Suspend this member?"
            : "Remove this content?"
        }
        message={
          confirm?.action === "suspend"
            ? "This removes the content and suspends their club account. You can restore access here."
            : "This removes the reported content from the app."
        }
        confirmLabel={
          confirm?.action === "suspend" ? "Remove and suspend" : "Remove"
        }
        destructive
        busy={action.busy}
        error={action.error}
        onConfirm={() => {
          if (confirm) resolve(confirm.item, confirm.action);
        }}
        onClose={() => setConfirm(null)}
      />
    </Page>
  );
}
const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, padding: 16, borderRadius: 12 },
  details: { gap: 10 },
  meta: { color: colors.muted, fontSize: 13 },
  title: { color: colors.ink, fontWeight: "700", fontSize: 18 },
});
