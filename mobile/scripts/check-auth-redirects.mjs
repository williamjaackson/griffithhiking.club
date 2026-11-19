// Exercises Supabase's real OAuth redirect policy without signing in a user.
// The controlled cancellation produces an auth-log entry but no account/session.
import { randomBytes } from "node:crypto";

const projectUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!projectUrl || !publishableKey)
  throw new Error(
    "Configure the public Supabase URL and publishable key first.",
  );
const redirects = process.argv.slice(2);
if (!redirects.length)
  redirects.push(
    "griffithhiking://auth/callback",
    "http://localhost:8081/auth/callback",
  );
for (const requested of redirects) {
  const start = new URL("/auth/v1/authorize", projectUrl);
  start.search = new URLSearchParams({
    provider: "azure",
    redirect_to: requested,
    scopes: "openid profile email",
    code_challenge: randomBytes(32).toString("base64url"),
    code_challenge_method: "s256",
  }).toString();
  const response = await fetch(start, {
    redirect: "manual",
    headers: { apikey: publishableKey },
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== 302 || !response.headers.get("location"))
    throw new Error("OAuth authorization did not return a redirect.");
  const microsoft = new URL(response.headers.get("location"));
  if (
    microsoft.hostname !== "login.microsoftonline.com" ||
    !microsoft.searchParams.get("state")
  )
    throw new Error("Unexpected Microsoft authorization response.");
  const callback = new URL("/auth/v1/callback", projectUrl);
  callback.search = new URLSearchParams({
    error: "access_denied",
    error_description: "Controlled redirect diagnostic; no user signed in",
    state: microsoft.searchParams.get("state"),
  }).toString();
  const responseBack = await fetch(callback, {
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!responseBack.headers.get("location"))
    throw new Error("OAuth callback did not return a redirect.");
  const actual = new URL(responseBack.headers.get("location"));
  const wanted = new URL(requested);
  const matches =
    actual.protocol === wanted.protocol &&
    actual.host === wanted.host &&
    actual.pathname === wanted.pathname;
  // Never log OAuth state, codes, token fragments or headers.
  console.log(
    `${matches ? "PASS" : "FAIL"}: ${wanted.protocol}//${wanted.host}${wanted.pathname} → ${actual.protocol}//${actual.host}${actual.pathname}`,
  );
  if (!matches) process.exitCode = 1;
}
