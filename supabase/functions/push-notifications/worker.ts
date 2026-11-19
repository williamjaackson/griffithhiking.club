export type Delivery = {
  id: string;
  lease: string;
  to: string;
  title: string;
  body: string;
  ttl: number;
  threadId?: string;
  collapseId?: string;
  data: {
    notificationId: string;
    memberId: string;
    eventId?: string | null;
    channelId?: string;
    messageId?: string;
    kind: string;
  };
};
export type Receipt = { id: string; lease: string; ticketId: string };
type Result = { status?: string; id?: string; details?: { error?: string } };
export type Finish = (
  id: string,
  lease: string,
  result: string,
  ticket: string | null,
  error: string | null,
) => Promise<void>;
const retryable = new Set([
  "MessageRateExceeded",
  "ExpoServerError",
  "ProviderError",
]);
async function post(endpoint: string, body: unknown, send: typeof fetch) {
  const response = await send(`https://exp.host/--/api/v2/push/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Push HTTP ${response.status}`);
  return await response.json();
}
export async function sendDeliveries(
  deliveries: Delivery[],
  finish: Finish,
  send: typeof fetch = fetch,
) {
  if (!deliveries.length) return;
  let tickets: Result[];
  try {
    const response = await post(
      "send",
      deliveries.map(
        ({ to, title, body, ttl, data, threadId, collapseId }) => ({
          to,
          title,
          body,
          ttl,
          data,
          threadId,
          collapseId,
          tag: collapseId,
          sound: data.kind.startsWith("gallery_") ? undefined : "default",
          channelId:
            data.kind === "chat_message"
              ? "chats"
              : data.kind.startsWith("gallery_")
                ? "gallery"
                : "events",
          priority: data.kind.startsWith("gallery_") ? "normal" : "high",
        }),
      ),
      send,
    );
    if (
      !Array.isArray(response.data) ||
      response.data.length !== deliveries.length
    )
      throw new Error("Invalid push response");
    tickets = response.data;
  } catch {
    await Promise.all(
      deliveries.map((d) =>
        finish(d.id, d.lease, "retry", null, "Push service unavailable"),
      ),
    );
    return;
  }
  for (let i = 0; i < deliveries.length; i++) {
    const d = deliveries[i],
      ticket = tickets[i];
    if (ticket?.status === "ok" && typeof ticket.id === "string")
      await finish(d.id, d.lease, "ticket", ticket.id, null);
    else {
      const error = ticket?.details?.error ?? "InvalidPushTicket";
      await finish(
        d.id,
        d.lease,
        retryable.has(error) || error === "InvalidPushTicket"
          ? "retry"
          : "failed",
        null,
        error,
      );
    }
  }
}
export async function checkReceipts(
  receipts: Receipt[],
  finish: Finish,
  send: typeof fetch = fetch,
) {
  if (!receipts.length) return;
  let results: Record<string, Result>;
  try {
    const response = await post(
      "getReceipts",
      { ids: receipts.map((r) => r.ticketId) },
      send,
    );
    if (
      !response.data ||
      typeof response.data !== "object" ||
      Array.isArray(response.data)
    )
      throw new Error("Invalid receipts");
    results = response.data;
  } catch {
    await Promise.all(
      receipts.map((r) =>
        finish(
          r.id,
          r.lease,
          "receipt_retry",
          null,
          "Receipt service unavailable",
        ),
      ),
    );
    return;
  }
  for (const r of receipts) {
    const receipt = results[r.ticketId];
    if (!receipt) await finish(r.id, r.lease, "receipt_retry", null, null);
    else if (receipt.status === "ok")
      await finish(r.id, r.lease, "sent", null, null);
    else {
      const error = receipt.details?.error ?? "InvalidPushReceipt";
      // A known provider rejection may be retried; an absent receipt never resends a possibly delivered push.
      await finish(
        r.id,
        r.lease,
        retryable.has(error) ? "retry" : "failed",
        null,
        error,
      );
    }
  }
}
