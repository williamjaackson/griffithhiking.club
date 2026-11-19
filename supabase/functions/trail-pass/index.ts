import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  signPass,
  decodeBase64Url,
  encodeBase64Url,
  type PassClaims,
  type PassPublicKey,
} from "../../../mobile/src/domain/pass-credential.ts";
import {
  signHostPermit,
  signOnlineCheckout,
  verifyReceipt,
  type HostClaims,
  type CheckInReceipt,
} from "../../../mobile/src/domain/checkin-credential.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
function signingKey(kid: string, keys: PassPublicKey[]) {
  const secrets = JSON.parse(Deno.env.get("TRAIL_PASS_SIGNING_KEYS") ?? "{}");
  if (typeof secrets[kid] !== "string")
    throw new Error("Trail pass signing is not configured.");
  const key = decodeBase64Url(secrets[kid]);
  if (
    key.length !== 32 ||
    !keys.some(
      (k) =>
        k.id === kid && k.key === encodeBase64Url(ed25519.getPublicKey(key)),
    )
  )
    throw new Error("Trail pass signing configuration does not match.");
  return key;
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS")
    return new Response("ok", { headers: cors });
  if (request.method !== "POST") return response({ error: "Use POST." }, 405);
  try {
    const authorization = request.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer "))
      return response({ error: "Sign in to continue." }, 401);
    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: identity, error: identityError } =
      await userClient.auth.getUser(authorization.slice(7));
    if (identityError || !identity.user)
      return response(
        { error: "Sign in to continue." },
        identityError?.status && identityError.status >= 500 ? 503 : 401,
      );
    const text = await request.text();
    if (text.length > 160_000)
      return response({ error: "Request is too large." }, 413);
    const body = JSON.parse(text);
    const { data: publicKeys, error: keyError } =
      await admin.rpc("trail_pass_keys");
    if (keyError) throw keyError;
    const keys = publicKeys as PassPublicKey[];
    if (body.action === "removals" || body.action === "checkout-removals") {
      const checkout = body.action === "checkout-removals";
      if (!Array.isArray(body.removals) || body.removals.length > 25)
        return response({ error: "Send at most 25 removals at a time." }, 400);
      const results = [];
      for (const removal of body.removals) {
        if (!removal || typeof removal !== "object")
          return response({ error: "Invalid removal." }, 400);
        const { error } = await userClient.rpc(
          checkout ? "remove_event_checkout" : "remove_hike_checkin",
          {
            hike_id: removal.eventId,
            target_member: removal.memberId,
            removal_time: removal.at,
            operation_id: removal.id,
          },
        );
        if (error && !["22023", "42501", "22P02"].includes(error.code))
          throw error;
        results.push({
          id: removal.id,
          status: error ? "rejected" : "accepted",
          ...(error ? { error: error.message } : {}),
        });
      }
      const { data: removals, error } = await userClient.rpc(
        checkout ? "checkout_removals" : "checkin_removals",
      );
      if (error) throw error;
      return response({ results, removals });
    }
    if (body.action === "attendance") {
      const { data, error } = await userClient.rpc("my_attendance_receipts");
      if (error) throw error;
      return response({ ...data, keys });
    }
    if (body.action === "checkout") {
      const { data, error } = await userClient.rpc("prepare_my_checkout", {
        event_id: body.eventId,
      });
      if (error) throw error;
      const original = data.checkin as CheckInReceipt;
      const { host, pass } = verifyReceipt(original, keys);
      if (
        pass.sub !== identity.user.id ||
        host.event !== body.eventId ||
        original.action
      )
        return response(
          { error: "Attendance does not match your account." },
          403,
        );
      const receipt = signOnlineCheckout(
        {
          id: crypto.randomUUID(),
          at: Math.max(
            Math.floor(Date.now() / 1000),
            original.at,
            data.notBefore ?? 0,
          ),
          method: "network",
          action: "check-out",
          checkInId: original.id,
          checkedInAt: original.at,
          kid: data.kid,
          permit: original.permit,
          pass: original.pass,
        },
        signingKey(data.kid, keys),
      );
      const { data: saved, error: saveError } = await admin.rpc(
        "record_online_checkout",
        {
          member_id: identity.user.id,
          event_id: host.event,
          receipt_data: receipt,
        },
      );
      if (saveError) throw saveError;
      return response({ receipt: saved, keys });
    }
    if (body.action === "pass") {
      const { data, error } = await userClient.rpc("prepare_my_trail_pass");
      if (error) throw error;
      const claims = data.claims as PassClaims;
      const barcode =
        data.barcode ?? signPass(claims, data.kid, signingKey(data.kid, keys));
      if (!data.barcode) {
        const { error } = await admin.rpc("publish_trail_pass", {
          pass_id: claims.jti,
          barcode_value: barcode,
        });
        if (error) throw error;
      }
      return response({ barcode, keys, expiresAt: claims.exp });
    }
    if (body.action === "prepare") {
      const { data, error } = await userClient.rpc("prepare_hike_checkin", {
        hike_id: body.eventId,
        device_public_key: body.devicePublicKey,
      });
      if (error) throw error;
      const claims = data.permitClaims as HostClaims;
      const permit = signHostPermit(
        claims,
        data.kid,
        signingKey(data.kid, keys),
      );
      const { error: publishError } = await admin.rpc(
        "publish_checkin_permit",
        { preparation_id: data.id, permit_value: permit },
      );
      if (publishError) throw publishError;
      const { permitClaims: _, kid: __, ...snapshot } = data;
      const { data: removals, error: removalError } =
        await userClient.rpc("checkin_removals");
      if (removalError) throw removalError;
      const { data: checkoutRemovals, error: checkoutRemovalError } =
        await userClient.rpc("checkout_removals");
      if (checkoutRemovalError) throw checkoutRemovalError;
      return response({
        ...snapshot,
        permit,
        removals: removals.filter(
          (r: { eventId: string }) => r.eventId === body.eventId,
        ),
        checkoutRemovals: checkoutRemovals.filter(
          (r: { eventId: string }) => r.eventId === body.eventId,
        ),
      });
    }
    if (body.action === "sync") {
      if (!Array.isArray(body.receipts) || body.receipts.length > 25)
        return response({ error: "Send at most 25 check-ins at a time." }, 400);
      const results = [];
      for (const raw of body.receipts) {
        const receipt = raw as CheckInReceipt;
        try {
          if (receipt.method === "network")
            throw new Error("Online check-outs are saved by the server.");
          const { host, pass } = verifyReceipt(receipt, keys);
          const { data, error } = await admin.rpc(
            receipt.action === "check-out"
              ? "record_verified_checkout"
              : "record_verified_checkin",
            {
              uploader_id: identity.user.id,
              preparation_id: host.jti,
              pass_id: pass.jti,
              receipt_id: receipt.id,
              scanned_at: receipt.at,
              receipt_data: receipt,
            },
          );
          if (error) {
            if (!["22023", "42501", "23505"].includes(error.code))
              throw Object.assign(
                new Error("Check-ins could not sync. Try again."),
                { temporary: true },
              );
            throw new Error(error.message);
          }
          results.push({ id: receipt.id, status: data });
        } catch (error) {
          if (error && typeof error === "object" && "temporary" in error)
            throw error;
          results.push({
            id: typeof receipt?.id === "string" ? receipt.id : null,
            status: "rejected",
            error:
              error instanceof Error
                ? error.message
                : "Invalid check-in record.",
          });
        }
      }
      return response({ results });
    }
    return response({ error: "Unknown action." }, 400);
  } catch (error) {
    const message =
      error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "Request could not be completed.";
    const status =
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "42501"
        ? 403
        : 400;
    return response({ error: message }, status);
  }
});
