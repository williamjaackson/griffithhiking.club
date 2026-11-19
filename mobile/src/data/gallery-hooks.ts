import { onGalleryRefresh } from "./gallery-refresh";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useClub } from "./club-provider";
import { database } from "./supabase";
import { allGalleryPhotos } from "./gallery";
import type { GalleryAlbum, GalleryPage } from "../domain/gallery";
const message = (cause: unknown, fallback: string) =>
  cause &&
  typeof cause === "object" &&
  "code" in cause &&
  cause.code === "42501"
    ? "Album unavailable."
    : fallback;
export function useGalleryAlbums(search: string) {
  const owner = useClub().member?.id;
  const [data, setData] = useState<GalleryAlbum[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [hasMore, setHasMore] = useState(false);
  const rows = useRef(data),
    generation = useRef(0),
    paging = useRef(false),
    active = useRef(false);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const r = await database().rpc("gallery_albums", {
        search_query: search,
      });
      if (!active.current || request !== generation.current) return;
      if (r.error) throw r.error;
      rows.current = r.data;
      setData(r.data);
      setHasMore(r.data.length === 24);
      setError(null);
    } catch {
      if (active.current && request === generation.current)
        setError("Couldn’t refresh albums. Pull down to try again.");
    } finally {
      if (active.current && request === generation.current) setLoading(false);
    }
  }, [search]);
  useFocusEffect(
    useCallback(() => {
      if (!owner) return;
      active.current = true;
      const off = onGalleryRefresh(() => void refresh());
      const timer = setTimeout(() => void refresh(), 150);
      return () => {
        active.current = false;
        generation.current++;
        clearTimeout(timer);
        off();
      };
    }, [refresh, owner]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && active.current) void refresh();
    });
    return () => sub.remove();
  }, [refresh]);
  const more = async () => {
    const last = rows.current.at(-1);
    if (!last || !hasMore || paging.current) return;
    const request = generation.current;
    paging.current = true;
    try {
      const r = await database().rpc("gallery_albums", {
        search_query: search,
        before_date: last.date,
        before_id: last.id,
      });
      if (!active.current || request !== generation.current) return;
      if (r.error) throw r.error;
      const known = new Set(rows.current.map((a) => a.id));
      rows.current = [
        ...rows.current,
        ...r.data.filter((a) => !known.has(a.id)),
      ];
      setData(rows.current);
      setHasMore(r.data.length === 24);
      setError(null);
    } catch {
      if (active.current && request === generation.current)
        setError("Couldn’t load more albums. Try again.");
    } finally {
      paging.current = false;
    }
  };
  return { data, loading, error, refresh, more };
}
export function useGalleryAlbum(id: string) {
  const owner = useClub().member?.id;
  const [data, setData] = useState<GalleryPage | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [revision, setRevision] = useState(0);
  const controller = useRef<AbortController | null>(null),
    active = useRef(false);
  const refresh = useCallback(async () => {
    controller.current?.abort();
    const run = new AbortController();
    controller.current = run;
    try {
      const result = await allGalleryPhotos(id, run.signal);
      if (run.signal.aborted || !active.current) return;
      setData(result);
      setError(null);
      setRevision((v) => v + 1);
      if (AppState.currentState === "active")
        void database()
          .rpc("gallery_seen", { event: id, through_seq: result.album.lastSeq })
          .then(
            () => {},
            () => {},
          );
    } catch (cause) {
      if (run.signal.aborted || !active.current) return;
      const text = message(
        cause,
        "Couldn’t refresh photos. Pull down to try again.",
      );
      if (text === "Album unavailable.") setData(null);
      setError(text);
    } finally {
      if (!run.signal.aborted && active.current) setLoading(false);
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      if (!owner) return;
      active.current = true;
      void refresh();
      const off = onGalleryRefresh((event) => {
        if (event === id) void refresh();
      });
      return () => {
        active.current = false;
        controller.current?.abort();
        off();
      };
    }, [refresh, owner, id]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && active.current) void refresh();
    });
    return () => sub.remove();
  }, [refresh]);
  return { data, loading, error, refresh, revision };
}
