import type { ClubEvent, EventInput } from "./club.ts";
const kinds = new Set([
  "event_published",
  "registration_approved",
  "application_declined",
  "registration_removed",
  "event_changed",
  "event_cancelled",
  "event_reminder",
  "draft_created",
  "gallery_photos",
  "gallery_contribution_reminder",
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function notificationTarget(
  data: Record<string, unknown>,
  memberId: string,
  admin: boolean,
) {
  if (data.kind === "moderation_needed") {
    return admin &&
      data.memberId === memberId &&
      typeof data.notificationId === "string" &&
      uuid.test(data.notificationId)
      ? { pathname: "/admin/moderation" as const }
      : null;
  }
  if (data.kind === "chat_message") {
    return data.memberId === memberId &&
      typeof data.notificationId === "string" &&
      uuid.test(data.notificationId) &&
      typeof data.channelId === "string" &&
      uuid.test(data.channelId)
      ? { pathname: "/chat/[id]" as const, params: { id: data.channelId } }
      : null;
  }
  if (
    data.memberId !== memberId ||
    typeof data.eventId !== "string" ||
    !uuid.test(data.eventId) ||
    typeof data.notificationId !== "string" ||
    !uuid.test(data.notificationId) ||
    typeof data.kind !== "string" ||
    !kinds.has(data.kind)
  )
    return null;
  if (
    data.kind === "gallery_photos" ||
    data.kind === "gallery_contribution_reminder"
  )
    return { pathname: "/gallery/[id]" as const, params: { id: data.eventId } };
  if (data.kind === "draft_created")
    return admin
      ? { pathname: "/admin/edit-hike" as const, params: { id: data.eventId } }
      : null;
  return { pathname: "/events/[id]" as const, params: { id: data.eventId } };
}
export function eventNotificationChange(
  input: EventInput,
  original?: ClubEvent,
) {
  if (!original?.published || original.cancelledAt)
    return { changed: false, includePending: false };
  const includePending =
    input.start !== original.start ||
    input.end !== original.end ||
    input.place !== original.place;
  return {
    changed:
      includePending ||
      input.timeLabel !== original.timeLabel ||
      input.meetingPoint !== original.meetingPoint,
    includePending,
  };
}

export function notificationIsCurrentScreen(
  data: Record<string, unknown>,
  memberId: string,
  pathname: string,
) {
  const target = notificationTarget(data, memberId, true);
  if (!target) return false;
  return (
    pathname ===
    (target.params
      ? target.pathname.replace("[id]", target.params.id)
      : target.pathname)
  );
}
