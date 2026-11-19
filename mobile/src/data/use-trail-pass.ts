import { useCallback, useEffect, useRef, useState } from "react";
import { useClub } from "./club-provider";
import { savedPass, refreshPass } from "./checkin-store";
import { verifyPass } from "../domain/pass-credential";
import type { SavedPass } from "../domain/checkin";
export function useTrailPass() {
  const { member } = useClub();
  const owner = member?.id;
  const revision = useRef(0);
  const [snapshot, setSnapshot] = useState<{
    owner: string;
    pass: SavedPass;
  } | null>(null);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (!owner) return;
    const request = ++revision.current;
    setError(null);
    setBusy(true);
    try {
      const pass = await refreshPass(owner);
      if (request !== revision.current) return;
      setSnapshot({ owner, pass });
      setError(null);
    } catch (error) {
      if (request !== revision.current) return;
      setError(
        error instanceof Error
          ? error.message
          : "Refresh your pass when online.",
      );
    } finally {
      if (request === revision.current) setBusy(false);
    }
  }, [owner]);
  const invalidate = useCallback(() => {
    revision.current++;
  }, []);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    void savedPass(owner)
      .then((pass) => {
        if (active && pass) setSnapshot({ owner, pass });
      })
      .catch(() => {})
      .then(() => {
        if (active) void refresh();
      });
    return () => {
      active = false;
      invalidate();
    };
  }, [owner, refresh, invalidate]);
  const pass = snapshot && snapshot.owner === owner ? snapshot.pass : null;
  let valid = false;
  if (pass && owner) {
    try {
      valid = verifyPass(pass.barcode, pass.keys).sub === owner;
    } catch {
      /* An expired pass remains hidden until refreshed. */
    }
  }
  return { pass: valid ? pass : null, busy, error, refresh };
}
