import { database } from "./supabase";
export async function checkinApi<T>(body: unknown): Promise<T> {
  const { data, error } = await database().functions.invoke("trail-pass", {
    body: body as Record<string, unknown>,
  });
  if (error) {
    let message =
      "Couldn’t connect. Your saved attendance is still on this device.";
    if (error.context instanceof Response) {
      try {
        const payload = await error.context.json();
        if (typeof payload.error === "string") {
          // Older server functions retain these messages for installed clients.
          const legacyMessages: Record<string, string> = {
            "Hike unavailable.": "Event unavailable.",
            "Member is no longer confirmed for this hike.":
              "Member is no longer confirmed for this event.",
          };
          message = legacyMessages[payload.error] ?? payload.error;
        }
      } catch {
        /* Keep the network fallback. */
      }
    }
    throw Object.assign(new Error(message), {
      retryable:
        !(error.context instanceof Response) || error.context.status >= 500,
      status:
        error.context instanceof Response ? error.context.status : undefined,
    });
  }
  if (!data || data.error)
    throw new Error(data?.error ?? "No response from the check-in service.");
  return data as T;
}
