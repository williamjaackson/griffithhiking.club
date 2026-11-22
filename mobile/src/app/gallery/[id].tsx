import { ReportDialog } from "../../components/content-report";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useClub } from "../../data/club-provider";
import { useGalleryAlbum } from "../../data/gallery-hooks";
import { database } from "../../data/supabase";
import {
  discardGalleryUpload,
  pendingGalleryUploads,
  pickGalleryPhotos,
  uploadGalleryPhoto,
} from "../../data/gallery";
import { galleryFiles } from "../../data/gallery-files";
import { gallerySaveLabel, saveGalleryPhotos } from "../../data/gallery-save";
import { GalleryImage } from "../../components/gallery-image";
import { GalleryViewer } from "../../components/gallery-viewer";
import { Popup } from "../../components/popup";
import { NothingHere } from "../../components/nothing-here";
import { Button, Icon } from "../../components/ui";
import { ErrorText, useAction } from "../../components/forms";
import { EventConfirmation } from "../../components/event-confirmation";
import { colors, typography } from "../../theme";
import type { GalleryPhoto, GalleryUpload } from "../../domain/gallery";
function PendingImage({ photo }: { photo: GalleryUpload }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void galleryFiles
      .get(photo)
      .then((f) => {
        if (alive) setUri(f.previewUri);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [photo]);
  return uri ? (
    <Image
      source={{ uri }}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
    />
  ) : (
    <ActivityIndicator color={colors.olive} />
  );
}
export default function AlbumRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const owner = useClub().member?.id;
  return <Album key={`${owner}:${id}`} id={id} owner={owner} />;
}
function Album({ id, owner }: { id: string; owner?: string }) {
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const nextReport = useRef<string | null>(null);
  const insets = useSafeAreaInsets(),
    history = useGalleryAlbum(id),
    album = history.data?.album,
    photos = history.data?.photos ?? [];
  const [gridWidth, setGridWidth] = useState(0);
  const cellSize = Math.max(1, (gridWidth - 14) / 3);
  const uploadOpen = useRef(false);
  const pickingRun = useRef(false);
  const [refreshing, setRefreshing] = useState(false),
    [selecting, setSelecting] = useState(false),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [viewing, setViewing] = useState<number | null>(null),
    [options, setOptions] = useState<GalleryPhoto | null>(null),
    [deleting, setDeleting] = useState<GalleryPhoto | null>(null),
    [adding, setAdding] = useState(false),
    [pending, setPending] = useState<GalleryUpload[]>([]),
    [picking, setPicking] = useState(false),
    [uploading, setUploading] = useState(false),
    [uploadError, setUploadError] = useState<string | null>(null),
    [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 }),
    [saveJob, setSaveJob] = useState<GalleryPhoto[] | null>(null),
    [saving, setSaving] = useState(false),
    [saveProgress, setSaveProgress] = useState({ done: 0, total: 0 }),
    [saveError, setSaveError] = useState<string | null>(null),
    [saveFinished, setSaveFinished] = useState(false);
  const uploadRun = useRef<AbortController | null>(null),
    saveRun = useRef<AbortController | null>(null),
    done = useRef(new Set<string>()),
    mounted = useRef(true);
  const action = useAction();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      uploadOpen.current = false;
      if (!uploadRun.current && !pickingRun.current)
        void discardPending().catch(() => {});
      uploadRun.current?.abort();
      saveRun.current?.abort();
    };
    // Album is keyed by owner and event, so cleanup always uses that account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function discardPending() {
    if (!owner) return;
    const rows = await pendingGalleryUploads(owner, id);
    await Promise.all(rows.map(discardGalleryUpload));
    if (mounted.current) setPending([]);
  }
  const openUpload = async () => {
    if (uploadRun.current || pickingRun.current) return;
    await discardPending();
    uploadOpen.current = true;
    setUploadError(null);
    setAdding(true);
  };
  const closeUpload = () => {
    uploadOpen.current = false;
    setAdding(false);
    uploadRun.current?.abort();
    if (!uploadRun.current && !pickingRun.current)
      void discardPending().catch(() => {});
  };
  const reloadPending = useCallback(async () => {
    if (owner) {
      const rows = await pendingGalleryUploads(owner, id);
      if (mounted.current) setPending(rows);
    }
  }, [id, owner]);
  const refresh = async () => {
    action.clearError();
    setUploadError(null);
    await Promise.all([history.refresh(), reloadPending()]);
  };
  const pick = async () => {
    if (!owner || picking || uploading) return;
    pickingRun.current = true;
    setPicking(true);
    setUploadError(null);
    try {
      await pickGalleryPhotos(owner, id);
    } catch (cause) {
      if (mounted.current) setUploadError(errorText(cause));
    } finally {
      if (mounted.current && uploadOpen.current) await reloadPending();
      else await discardPending();
      pickingRun.current = false;
      if (mounted.current) setPicking(false);
    }
  };
  const upload = async () => {
    if (uploadRun.current || uploading || !pending.length) return;
    const run = new AbortController();
    uploadRun.current = run;
    setUploading(true);
    setUploadError(null);
    setUploadProgress({ done: 0, total: pending.length });
    try {
      let count = 0;
      for (const p of pending) {
        run.signal.throwIfAborted();
        await uploadGalleryPhoto(p, run.signal);
        count++;
        if (mounted.current)
          setUploadProgress({ done: count, total: pending.length });
      }
      if (mounted.current) {
        uploadOpen.current = false;
        setAdding(false);
      }
    } catch (cause) {
      if (mounted.current && !run.signal.aborted)
        setUploadError(errorText(cause));
    } finally {
      if (!uploadOpen.current) await discardPending();
      if (mounted.current) {
        setUploading(false);
        await reloadPending();
        await history.refresh();
      }
      uploadRun.current = null;
    }
  };
  const beginSave = (items: GalleryPhoto[]) => {
    if (!items.length || saveRun.current) return;
    done.current = new Set();
    setSaveProgress({ done: 0, total: items.length });
    setSaveError(null);
    setSaveFinished(false);
    setSaveJob([...items]);
  };
  const save = async () => {
    if (!owner || !saveJob || saving || saveRun.current) return;
    const run = new AbortController();
    saveRun.current = run;
    setSaving(true);
    setSaveError(null);
    try {
      await saveGalleryPhotos(
        owner,
        saveJob,
        done.current,
        run.signal,
        (count, total) => {
          if (mounted.current) setSaveProgress({ done: count, total });
        },
      );
      if (mounted.current && !run.signal.aborted) setSaveFinished(true);
    } catch (cause) {
      if (mounted.current && !run.signal.aborted)
        setSaveError(errorText(cause));
    } finally {
      saveRun.current = null;
      if (mounted.current) setSaving(false);
    }
  };
  const overlays = (
    <>
      <GallerySheet
        visible={Boolean(options)}
        title="Photo"
        onDismiss={() => {
          if (nextReport.current) {
            setReportTarget(nextReport.current);
            nextReport.current = null;
          }
        }}
        onClose={() => setOptions(null)}
      >
        <Pressable
          style={styles.option}
          onPress={() => {
            const photo = options;
            setOptions(null);
            if (photo) setTimeout(() => beginSave([photo]), 180);
          }}
        >
          <Icon name="download-outline" size={22} color={colors.olive} />
          <Text style={styles.optionText}>{gallerySaveLabel}</Text>
        </Pressable>
        {album?.canSetCover && (
          <Pressable
            disabled={action.busy}
            style={styles.option}
            onPress={() =>
              void action.run(async () => {
                if (!options) return;
                const r = await database().rpc("gallery_set_cover", {
                  event: id,
                  photo: options.id,
                });
                if (r.error) throw r.error;
                setOptions(null);
                await history.refresh();
              })
            }
          >
            <Icon name="images-outline" size={22} color={colors.olive} />
            <Text style={styles.optionText}>Set as album cover</Text>
          </Pressable>
        )}
        {options && options.owner?.id !== owner && (
          <Pressable
            accessibilityRole="button"
            style={styles.option}
            onPress={() => {
              nextReport.current = options.id;
              setOptions(null);
            }}
          >
            <Icon name="flag-outline" size={22} color={colors.olive} />
            <Text style={styles.optionText}>Report photo</Text>
          </Pressable>
        )}
        {options?.canDelete && (
          <Pressable
            style={styles.option}
            onPress={() => {
              const p = options;
              setOptions(null);
              setTimeout(() => setDeleting(p), 180);
            }}
          >
            <Icon name="trash-outline" size={22} color={colors.danger} />
            <Text style={[styles.optionText, { color: colors.danger }]}>
              Delete photo
            </Text>
          </Pressable>
        )}
        <ErrorText message={action.error} />
      </GallerySheet>
      <GallerySheet
        visible={Boolean(saveJob)}
        title={
          saveFinished
            ? Platform.OS === "web"
              ? "Download ready"
              : "Saved to Photos"
            : gallerySaveLabel
        }
        onClose={() => {
          saveRun.current?.abort();
          setSaveJob(null);
        }}
      >
        <ErrorText message={saveError} />
        {saveFinished ? (
          <Button onPress={() => setSaveJob(null)}>Done</Button>
        ) : (
          <Button disabled={saving} onPress={() => void save()}>
            {saving
              ? `${Platform.OS === "web" ? "Downloading" : "Saving"} ${saveProgress.done} of ${saveProgress.total}…`
              : Platform.OS === "web"
                ? `Download ${(saveJob?.length ?? 0) - saveProgress.done} photos`
                : `Save ${(saveJob?.length ?? 0) - saveProgress.done} to Photos`}
          </Button>
        )}
        {saveError?.includes("Settings") && (
          <Pressable
            style={styles.textButton}
            onPress={() => void Linking.openSettings()}
          >
            <Text style={styles.link}>Open Settings</Text>
          </Pressable>
        )}
      </GallerySheet>
      <ReportDialog
        id={reportTarget}
        kind="gallery"
        onClose={() => setReportTarget(null)}
      />
      <EventConfirmation
        visible={Boolean(deleting)}
        title="Delete photo?"
        message="This removes the photo from the event album."
        confirmLabel="Delete photo"
        destructive
        busy={action.busy}
        error={action.error}
        onClose={() => {
          setDeleting(null);
          action.clearError();
        }}
        onConfirm={() =>
          void action.run(async () => {
            if (!deleting) return;
            const r = await database().rpc("gallery_delete", {
              photo: deleting.id,
            });
            if (r.error) throw r.error;
            setDeleting(null);
            setViewing(null);
            await history.refresh();
          })
        }
      />
    </>
  );
  const picked = photos.filter((p) => selected.has(p.id));
  const toggle = (photo: GalleryPhoto) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(photo.id)) next.delete(photo.id);
      else next.add(photo.id);
      return next;
    });
  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <Stack.Screen
        options={{
          title: "",
          headerRight: () =>
            album ? (
              <Pressable
                accessibilityLabel="Add photos"
                style={styles.icon}
                onPress={() => void openUpload()}
              >
                <Icon name="add" size={27} color={colors.olive} />
              </Pressable>
            ) : null,
        }}
      />
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        data={photos}
        numColumns={2}
        columnWrapperStyle={{ gap: 4 }}
        keyExtractor={(p) => p.id}
        extraData={selected}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.olive}
            onRefresh={() => {
              setRefreshing(true);
              void refresh().finally(() => setRefreshing(false));
            }}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.intro}>
              {album && (
                <>
                  <Text style={[styles.title, typography.display]}>
                    {album.title}
                  </Text>
                  <View style={styles.meta}>
                    <Text style={styles.muted}>
                      {new Date(album.date + "T12:00:00").toLocaleDateString(
                        "en-AU",
                        { day: "numeric", month: "long", year: "numeric" },
                      )}
                    </Text>
                    <Text style={styles.muted}>
                      {album.count ? `${album.count} photos` : ""}
                    </Text>
                  </View>
                </>
              )}
              <ErrorText message={history.error ?? action.error} />
            </View>
            {photos.length > 0 && (
              <View style={styles.tools}>
                {selecting ? (
                  <>
                    <Pressable
                      style={styles.textButton}
                      onPress={() =>
                        setSelected(
                          picked.length === photos.length
                            ? new Set()
                            : new Set(photos.map((p) => p.id)),
                        )
                      }
                    >
                      <Text style={styles.link}>
                        {picked.length === photos.length
                          ? "Deselect all"
                          : "Select all"}
                      </Text>
                    </Pressable>
                    <Text style={styles.muted}>{picked.length} selected</Text>
                    <Pressable
                      style={styles.textButton}
                      onPress={() => setSelecting(false)}
                    >
                      <Text style={styles.link}>Done</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Pressable
                      style={styles.textButton}
                      onPress={() => {
                        setSelected(new Set());
                        setSelecting(true);
                      }}
                    >
                      <Text style={styles.link}>Select</Text>
                    </Pressable>
                    <Pressable
                      style={styles.textButton}
                      accessibilityLabel="Save whole album"
                      onPress={() => beginSave(photos)}
                    >
                      <Icon
                        name="download-outline"
                        size={19}
                        color={colors.olive}
                      />
                      <Text style={styles.link}>{gallerySaveLabel}</Text>
                    </Pressable>
                  </>
                )}
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          history.loading ? (
            <ActivityIndicator color={colors.olive} />
          ) : album ? (
            <View>
              <NothingHere />
              <Pressable
                style={[styles.textButton, { alignSelf: "center" }]}
                onPress={() => void openUpload()}
              >
                <Icon name="add" size={18} color={colors.olive} />
                <Text style={styles.link}>Add photos</Text>
              </Pressable>
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <Pressable
            style={[
              styles.photo,
              selecting && selected.has(item.id) && styles.selectedPhoto,
            ]}
            accessibilityRole={selecting ? "checkbox" : "button"}
            accessibilityState={
              selecting ? { checked: selected.has(item.id) } : undefined
            }
            accessibilityLabel={`${selecting ? "Select" : "Open"} photo ${index + 1}`}
            onPress={() => (selecting ? toggle(item) : setViewing(index))}
            onLongPress={() => {
              setSelecting(true);
              setSelected(new Set([item.id]));
            }}
            delayLongPress={300}
          >
            <GalleryImage path={item.previewPath} revision={history.revision} />
            {selecting && (
              <View
                style={[styles.tick, selected.has(item.id) && styles.tickOn]}
              >
                {selected.has(item.id) && (
                  <Icon name="checkmark" size={17} color="#fff" />
                )}
              </View>
            )}
          </Pressable>
        )}
      />
      {selecting && (
        <View style={styles.footer}>
          <Button disabled={!picked.length} onPress={() => beginSave(picked)}>
            <Icon name="download-outline" size={19} color={colors.card} />{" "}
            {Platform.OS === "web"
              ? `Download ${picked.length} photos`
              : `Save ${picked.length} to Photos`}
          </Button>
        </View>
      )}
      {viewing !== null && photos[viewing] ? (
        <GalleryViewer
          photos={photos}
          initialIndex={viewing}
          onClose={() => setViewing(null)}
          onSave={(p) => beginSave([p])}
          onOptions={(p) => setOptions(p)}
        >
          {overlays}
        </GalleryViewer>
      ) : (
        overlays
      )}
      <GallerySheet visible={adding} title="Add photos" onClose={closeUpload}>
        <View onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
          <FlatList<GalleryUpload | null>
            data={[...pending, null]}
            numColumns={3}
            keyExtractor={(p) => p?.id ?? "choose"}
            style={{
              flexGrow: 0,
              height: Math.min(
                280,
                Math.ceil((pending.length + 1) / 3) * (cellSize + 7) - 7,
              ),
            }}
            columnWrapperStyle={{ gap: 7 }}
            contentContainerStyle={{ gap: 7 }}
            renderItem={({ item: p }) =>
              p ? (
                <View
                  style={[
                    styles.pendingPhoto,
                    { width: cellSize, height: cellSize },
                  ]}
                >
                  <PendingImage photo={p} />
                  <Pressable
                    disabled={uploading || picking}
                    accessibilityLabel="Remove selected photo"
                    style={styles.remove}
                    onPress={() =>
                      void action.run(async () => {
                        await discardGalleryUpload(p);
                        await reloadPending();
                      })
                    }
                  >
                    <Icon name="close" size={16} color="#fff" />
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  disabled={picking || uploading}
                  accessibilityLabel="Choose photos"
                  style={[styles.choose, { width: cellSize, height: cellSize }]}
                  onPress={() => void pick()}
                >
                  {picking ? (
                    <ActivityIndicator color={colors.olive} />
                  ) : (
                    <View style={styles.plus}>
                      <View style={styles.plusHorizontal} />
                      <View style={styles.plusVertical} />
                    </View>
                  )}
                </Pressable>
              )
            }
          />
        </View>
        <View style={styles.privacy}>
          <Icon name="lock-closed-outline" size={15} color={colors.muted} />
          <Text style={[styles.muted, { flex: 1, fontSize: 12 }]}>
            Only people who attended can see these photos.
          </Text>
        </View>
        <Text style={{ color: colors.muted }}>
          Club admins review photos before they appear in the album.
        </Text>
        <ErrorText message={uploadError ?? action.error} />
        <Button
          disabled={uploading || picking || !pending.length}
          onPress={() => void upload()}
        >
          {uploading
            ? `Uploading ${Math.min(uploadProgress.done + 1, uploadProgress.total)} of ${uploadProgress.total}…`
            : `Add ${pending.length || ""} photo${pending.length === 1 ? "" : "s"}`}
        </Button>
        {uploading && (
          <Pressable
            style={styles.textButton}
            onPress={() => uploadRun.current?.abort()}
          >
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
        )}
      </GallerySheet>
    </View>
  );
}
function errorText(cause: unknown) {
  return cause && typeof cause === "object" && "message" in cause
    ? String(cause.message)
    : "Something went wrong. Try again.";
}
function GallerySheet({
  visible,
  title,
  onClose,
  onDismiss,
  children,
}: {
  visible: boolean;
  title: string;
  onDismiss?: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Popup
      visible={visible}
      transparent
      onDismiss={onDismiss}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityLabel="Close popup"
          onPress={onClose}
        />
        <View
          style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom) }]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Pressable
              accessibilityLabel="Close popup"
              style={styles.close}
              onPress={onClose}
            >
              <Icon name="close" size={19} color={colors.forest} />
            </Pressable>
          </View>
          {children}
        </View>
      </View>
    </Popup>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: {
    paddingHorizontal: 8,
    paddingBottom: 18,
    width: "100%",
    maxWidth: 700,
    alignSelf: "center",
  },
  intro: { paddingHorizontal: 10, paddingTop: 7, paddingBottom: 10 },
  title: { fontSize: 30, lineHeight: 38, color: colors.ink },
  meta: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 16,
  },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingBottom: 8,
  },
  textButton: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  link: { color: colors.olive, fontSize: 14, fontWeight: "600" },
  photo: {
    flex: 1,
    maxWidth: "49.5%",
    aspectRatio: 1,
    marginBottom: 4,
    borderRadius: 5,
    overflow: "hidden",
    backgroundColor: colors.pale,
  },
  selectedPhoto: { borderWidth: 3, borderColor: colors.olive },
  tick: {
    position: "absolute",
    bottom: 8,
    right: 8,
    width: 25,
    height: 25,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: "#fff",
    backgroundColor: "rgba(21,23,19,.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  tickOn: { backgroundColor: colors.olive },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  icon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  overlay: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 13,
    maxHeight: "90%",
  },
  handle: {
    width: 34,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
  },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitle: { fontSize: 21, fontWeight: "600", color: colors.ink },
  close: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingPhoto: {
    borderRadius: 9,
    overflow: "hidden",
    backgroundColor: colors.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  remove: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 25,
    height: 25,
    borderRadius: 13,
    backgroundColor: "rgba(21,23,19,.7)",
    alignItems: "center",
    justifyContent: "center",
  },
  choose: {
    borderRadius: 9,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  plus: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  plusHorizontal: {
    position: "absolute",
    width: 24,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.olive,
  },
  plusVertical: {
    position: "absolute",
    height: 24,
    width: 2,
    borderRadius: 1,
    backgroundColor: colors.olive,
  },
  privacy: { flexDirection: "row", alignItems: "center", gap: 7 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
  },
  optionText: { fontSize: 15, color: colors.ink },
});
