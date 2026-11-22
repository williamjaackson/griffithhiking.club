import {
  clubToday,
  difficulties,
  httpsUrl,
  isRealDate,
  type Difficulty,
  type ClubEvent,
  type EventInput,
  type EventOrganiser,
} from "./club.ts";
export type HikeForm = {
  organiser: EventOrganiser | null;
  title: string;
  date: string;
  endDate: string;
  place: string;
  distance: string;
  difficulty: Difficulty | null;
  registrationMode: "open" | "approval";
  time: string;
  meetingPoint: string;
};
export function hikeForm(event?: ClubEvent): HikeForm {
  return {
    organiser: event?.organiser ?? null,
    title: event?.title ?? "",
    date: event ? event.start.split("-").reverse().join("/") : "",
    endDate: event?.end ? event.end.split("-").reverse().join("/") : "",
    place: event?.place ?? "",
    distance: event?.distance.replace(/\s*km$/i, "") ?? "",
    difficulty: event?.difficulty ?? null,
    registrationMode: event?.registrationMode ?? "open",
    time: event?.timeLabel ?? "",
    meetingPoint: event?.meetingPoint ?? "",
  };
}
export function hikeInput(
  form: HikeForm,
  today = clubToday(),
  existing?: ClubEvent,
): EventInput {
  const title = form.title.trim();
  const place = form.place.trim();
  if (title.length < 2 || title.length > 160)
    throw new Error("Enter an event name (2–160 characters).");
  if (place.length < 2 || place.length > 200)
    throw new Error("Enter a location for this event.");
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(form.date.trim());
  const start = parts
    ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`
    : "";
  if (!isRealDate(start)) throw new Error("Enter a valid date as DD/MM/YYYY.");
  if (start < today && start !== existing?.start)
    throw new Error("Choose today or a future date.");
  const endParts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(form.endDate.trim());
  const end = endParts
    ? `${endParts[3]}-${endParts[2].padStart(2, "0")}-${endParts[1].padStart(2, "0")}`
    : null;
  if (form.endDate.trim() && (!end || !isRealDate(end) || end < start))
    throw new Error("Enter an end date on or after the start date.");
  const distance = form.distance.trim().replace(",", ".");
  const unchangedDistance =
    existing && form.distance === hikeForm(existing).distance;
  if (
    !unchangedDistance &&
    distance &&
    (!/^\d+(?:\.\d+)?$/.test(distance) || Number(distance) <= 0)
  )
    throw new Error("Enter a distance greater than zero, in kilometres.");
  if (form.difficulty && !difficulties.includes(form.difficulty))
    throw new Error("Choose a difficulty.");
  if (!["open", "approval"].includes(form.registrationMode))
    throw new Error("Choose a registration type.");
  return {
    organiserId: form.organiser?.id ?? null,
    title,
    start,
    end,
    place,
    distance: unchangedDistance
      ? existing.distance
      : distance
        ? `${Number(distance)} km`
        : "",
    difficulty: form.difficulty,
    registrationMode: form.registrationMode,
    timeLabel: form.time.trim(),
    meetingPoint:
      existing && form.meetingPoint === existing.meetingPoint
        ? existing.meetingPoint
        : (httpsUrl(form.meetingPoint) ?? ""),
    kind: existing?.kind ?? "hike",
    detail: existing?.detail ?? "",
    description: existing?.description ?? "",
    imageUrl: existing?.imageUrl ?? null,
    applyUrl: existing?.applyUrl ?? null,
    published: existing?.published ?? false,
  };
}
