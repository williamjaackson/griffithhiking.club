import { clearGalleryData } from "./gallery";
import { clearChatData } from "./chat-store";
import { unregisterPush, setPushContext } from "./push-notifications";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { database, configured, supabase } from "./supabase";
import type { Database } from "./database.types";
import type { EmergencyContact } from "../domain/emergency-contact";
import { accountRole } from "../domain/member-role";
import type { Member } from "../domain/club";
import { secureCache } from "./secure-cache";

WebBrowser.maybeCompleteAuthSession();
type MemberRow = Database["public"]["Tables"]["members"]["Row"];
type Account = {
  emergency_contact: EmergencyContact | null;
  eligible: boolean;
  suspended?: boolean;
  suggested_name: string | null;
  is_officer: boolean;
  role?: unknown;
  member: MemberRow | null;
};
export function toMember(
  row: MemberRow,
  isOfficer = false,
  role?: unknown,
): Member {
  return {
    id: row.id,
    avatarSeed: row.avatar_seed ?? null,
    name: row.name,
    phone: row.phone,
    number: row.number,
    status: row.status as Member["status"],
    validUntil: row.valid_until,
    isOfficer,
    role: accountRole(role, isOfficer),
  };
}
export function authRedirect() {
  return Platform.OS === "web" && typeof window !== "undefined"
    ? `${window.location.origin}/auth/callback`
    : "griffithhiking://auth/callback";
}
const handledCodes = new Set<string>();
async function handleCallback(url: string) {
  const parsed = new URL(url);
  const expected = new URL(authRedirect());
  if (
    parsed.protocol !== expected.protocol ||
    parsed.host !== expected.host ||
    parsed.pathname !== expected.pathname
  )
    return;
  if (parsed.searchParams.has("error"))
    throw new Error(
      "Microsoft sign-in was not completed. Please try again with your Griffith student account.",
    );
  const code = parsed.searchParams.get("code");
  if (!code || handledCodes.has(code)) return;
  handledCodes.add(code);
  const { error } = await database().auth.exchangeCodeForSession(code);
  if (Platform.OS === "web")
    window.history.replaceState({}, "", "/auth/callback");
  if (error)
    throw new Error(
      "Sign-in could not be completed. Please start again from this device.",
    );
}
interface ClubContext {
  onboardingComplete: boolean;
  configured: boolean;
  loading: boolean;
  error: string | null;
  session: Session | null;
  account: Account | null;
  member: Member | null;
  refreshAccount: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  onboard: (
    name: string,
    phone: string | null,
    contact: EmergencyContact,
  ) => Promise<void>;
  updateProfile: (
    name: string,
    phone: string | null,
    contact: EmergencyContact,
  ) => Promise<void>;
  deleteAccount: () => Promise<void>;
}
const Context = createContext<ClubContext | null>(null);
export function ClubProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(configured);
  const [error, setError] = useState<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const generation = useRef(0);
  const allowOfflineRestore = useRef(true);
  const cachedOwner = useRef<string | null>(null);
  const authoritativeAccount = useRef(false);
  useEffect(() => {
    let active = true;
    void secureCache
      .getItem("ghc.offline-account")
      .then((raw) => {
        if (
          !raw ||
          !active ||
          !allowOfflineRestore.current ||
          authoritativeAccount.current
        )
          return;
        const saved = JSON.parse(raw) as {
          owner: string;
          account: Account;
          savedAt: number;
        };
        if (
          !saved.account?.eligible ||
          !saved.account.member ||
          !saved.account.emergency_contact ||
          saved.owner !== saved.account.member.id ||
          Date.now() - saved.savedAt > 90 * 86400_000 ||
          (sessionRef.current && sessionRef.current.user.id !== saved.owner)
        )
          return;
        cachedOwner.current = saved.owner;
        setAccount((previous) => previous ?? saved.account);
        setLoading(false);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const refreshAccount = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    const request = ++generation.current;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const { data, error } = await database()
      .rpc("app_account")
      .abortSignal(controller.signal)
      .then((result) => {
        clearTimeout(timeout);
        return result;
      });
    if (
      request !== generation.current ||
      current.user.id !== sessionRef.current?.user.id
    )
      return;
    if (error) {
      // Connectivity failures preserve the last authenticated profile. Offline
      // check-in still requires a valid, hike-scoped signed scanner permit.
      if (error.code === "42501" || error.code === "PGRST301") {
        authoritativeAccount.current = true;
        setAccount(null);
        cachedOwner.current = null;
        await secureCache.removeItem("ghc.offline-account").catch(() => {});
      }
      setError(
        "Offline. Saved passes and prepared events are still available.",
      );
    } else {
      authoritativeAccount.current = true;
      const next = data as unknown as Account;
      setError(null);
      setAccount(next);
      if (next?.eligible && next.member && next.emergency_contact) {
        cachedOwner.current = current.user.id;
        await secureCache
          .setItem(
            "ghc.offline-account",
            JSON.stringify({
              owner: current.user.id,
              account: next,
              savedAt: Date.now(),
            }),
          )
          .catch(() => {});
      } else {
        cachedOwner.current = null;
        await secureCache.removeItem("ghc.offline-account").catch(() => {});
      }
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    // Keep the auth callback synchronous; account RPC runs in the session effect.
    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, next) => {
        if (!alive) return;
        generation.current++;
        if (event === "SIGNED_OUT") {
          allowOfflineRestore.current = false;
          cachedOwner.current = null;
          setAccount(null);
          void secureCache.removeItem("ghc.offline-account").catch(() => {});
        } else if (
          next &&
          cachedOwner.current !== next.user.id &&
          sessionRef.current?.user.id !== next.user.id
        ) {
          allowOfflineRestore.current = true;
          setAccount(null);
          setLoading(true);
        }
        sessionRef.current = next;
        setSession(next);
        if (!next) setLoading(false);
      },
    );
    const callback = (url: string) =>
      handleCallback(url).catch((cause: unknown) => {
        if (alive) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Sign-in failed. Please try again.",
          );
          setLoading(false);
        }
      });
    const links = Linking.addEventListener("url", ({ url }) => {
      void callback(url);
    });
    void (async () => {
      try {
        const url = await Linking.getInitialURL();
        if (url) await callback(url);
        const { data, error } = await database().auth.getSession();
        if (error) throw error;
        if (alive) {
          sessionRef.current = data.session;
          setSession(data.session);
          if (!data.session) setLoading(false);
        }
      } catch {
        if (alive) {
          setError("Unable to restore sign-in. Please try again.");
          setLoading(false);
        }
      }
    })();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        supabase?.auth.startAutoRefresh();
        void refreshAccount();
      } else supabase?.auth.stopAutoRefresh();
    });
    // Invalidate outstanding RPCs when the provider unsubscribes.
    return () => {
      alive = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++;
      listener.subscription.unsubscribe();
      links.remove();
      appState.remove();
    };
  }, [refreshAccount]);
  useEffect(() => {
    // Defer RPC work until Supabase releases its auth event lock.
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (session && !cancelled) return refreshAccount();
    });
    return () => {
      cancelled = true;
    };
  }, [session, refreshAccount]);
  const signOut = async () => {
    if (session?.user.id) {
      await clearGalleryData(session.user.id);
      await clearChatData(session.user.id);
    }
    const unregistering = unregisterPush();
    setPushContext(null, "");
    await unregistering.catch(() => {});
    allowOfflineRestore.current = false;
    cachedOwner.current = null;
    await secureCache.removeItem("ghc.offline-account").catch(() => {});
    const { error } = await database().auth.signOut({ scope: "local" });
    if (error) throw error;
    setAccount(null);
    setError(null);
  };
  return (
    <Context.Provider
      value={{
        configured,
        onboardingComplete: Boolean(
          account?.member && account.emergency_contact,
        ),
        session,
        account,
        loading,
        error,
        member: account?.member
          ? toMember(account.member, account.is_officer, account.role)
          : null,
        refreshAccount,
        signOut,
        signIn: async () => {
          setError(null);
          const redirectTo = authRedirect();
          const { data, error } = await database().auth.signInWithOAuth({
            provider: "azure",
            options: {
              redirectTo,
              scopes: "openid profile email",
              skipBrowserRedirect: true,
              queryParams: { prompt: "select_account" },
            },
          });
          if (error) throw error;
          if (Platform.OS === "web") {
            window.location.assign(data.url);
            return;
          }
          const result = await WebBrowser.openAuthSessionAsync(
            data.url,
            redirectTo,
          );
          if (result.type === "success") await handleCallback(result.url);
        },
        onboard: async (name, phone, contact) => {
          const { error } = await database().rpc("complete_onboarding", {
            full_name: name,
            phone_number: phone,
            contact_name: contact.name,
            contact_relationship: contact.relationship,
            contact_phone: contact.phone,
          });
          if (error) throw error;
          await refreshAccount();
        },
        updateProfile: async (name, phone, contact) => {
          const { error } = await database().rpc("update_my_profile", {
            full_name: name,
            phone_number: phone,
            contact_name: contact.name,
            contact_relationship: contact.relationship,
            contact_phone: contact.phone,
          });
          if (error) throw error;
          await refreshAccount();
        },
        deleteAccount: async () => {
          const { error } = await database().rpc("delete_my_account");
          if (error) throw error;
          await signOut();
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useClub() {
  const value = useContext(Context);
  if (!value) throw new Error("ClubProvider is missing.");
  return value;
}
