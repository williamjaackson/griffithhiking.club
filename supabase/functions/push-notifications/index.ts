import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { sendDeliveries, checkReceipts } from "./worker.ts";
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
);
async function rpc(name: string, args = {}) {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error("Notification database operation failed");
  return data;
}
Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = request.headers.get("x-push-worker-secret");
  if (!secret || !/^[a-f0-9]{64}$/.test(secret))
    return new Response(null, { status: 401 });
  try {
    if (!(await rpc("authenticate_push_worker", { worker_secret: secret })))
      return new Response(null, { status: 401 });
    const finish = async (
      id: string,
      lease: string,
      result: string,
      ticket: string | null,
      error: string | null,
    ) => {
      await rpc("finish_push_delivery", {
        delivery_id: id,
        delivery_lease: lease,
        result,
        ticket,
        error_code: error,
      });
    };
    await checkReceipts(await rpc("claim_push_receipts"), finish);
    await sendDeliveries(await rpc("claim_push_deliveries"), finish);
    // Storage cleanup shares the existing authenticated worker schedule.
    const unused = (await rpc("claim_unused_photos")) as {
      id: string;
      paths: string[];
    }[];
    if (unused.length) {
      const { error } = await admin.storage
        .from("club-photos")
        .remove(unused.flatMap((photo) => photo.paths));
      if (!error)
        await rpc("finish_photo_cleanup", {
          photo_ids: unused.map((photo) => photo.id),
        });
    }
    const unusedGallery = (await rpc("claim_unused_gallery_photos")) as {
      id: string;
      paths: string[];
    }[];
    if (unusedGallery.length) {
      const { error } = await admin.storage
        .from("event-gallery")
        .remove(unusedGallery.flatMap((photo) => photo.paths));
      if (!error)
        await rpc("finish_gallery_cleanup", {
          photo_ids: unusedGallery.map((photo) => photo.id),
        });
    }
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    // Never log push tokens, member identifiers, notification bodies or the worker secret.
    return new Response(
      JSON.stringify({ error: "Notification processing failed" }),
      { status: 503 },
    );
  }
});
