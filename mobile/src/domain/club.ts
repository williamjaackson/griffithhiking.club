import type { MemberRole } from "./member-role.ts";
export type MembershipStatus = "pending" | "active" | "expired" | "revoked";

export interface Member {
  id: string;
  avatarSeed: string | null;
  name: string;
  phone: string | null;
  number: string;
  status: MembershipStatus;
  validUntil: string | null;
  isOfficer: boolean;
  role: MemberRole;
}

export const eventKinds = ["hike", "trip", "social", "meeting"] as const;
export const eventKindLabels = {
  hike: "Hike",
  trip: "Trip",
  social: "Social",
  meeting: "Meeting",
};
export function isTrailEvent(kind: EventKind) {
  return kind === "hike" || kind === "trip";
}
export const difficulties = [
  "easy",
  "easy-moderate",
  "moderate",
  "moderate-hard",
  "hard",
] as const;
export type EventKind = (typeof eventKinds)[number];
export type Difficulty = (typeof difficulties)[number];
export const difficultyLabels: Record<Difficulty, string> = {
  easy: "Easy",
  "easy-moderate": "Easy – Moderate",
  moderate: "Moderate",
  "moderate-hard": "Moderate – Hard",
  hard: "Hard",
};

export type MemberSummary = Pick<
  Member,
  "id" | "name" | "avatarSeed" | "isOfficer" | "role"
>;

export type EventOrganiser = MemberSummary;

export interface ClubEvent {
  cancelledAt?: string | null;
  id: string;
  title: string;
  start: string;
  end: string | null;
  place: string;
  detail: string;
  description: string;
  kind: EventKind;
  difficulty: Difficulty | null;
  organiser: EventOrganiser | null;
  registrationMode: "open" | "approval";
  registrationStatus:
    "none" | "pending" | "confirmed" | "declined" | "cancelled";
  detailsUnlocked: boolean;
  meetingPoint: string;
  timeLabel: string;
  distance: string;
  imageUrl: string | null;
  applyUrl: string | null;
  published: boolean;
  updatedAt: string;
}

export type EventInput = Omit<
  ClubEvent,
  "id" | "updatedAt" | "registrationStatus" | "detailsUnlocked" | "organiser"
> & { organiserId: string | null };

export function clubToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (name: string) =>
    parts.find((entry) => entry.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function upcomingEvents(
  events: ClubEvent[],
  today = clubToday(),
): ClubEvent[] {
  return events
    .filter(
      (event) =>
        event.published &&
        !event.cancelledAt &&
        (event.end ?? event.start) >= today,
    )
    .sort((a, b) => a.start.localeCompare(b.start));
}

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00Z`));
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

// A cached active record must never remain active beyond its stated expiry.
// The server remains authoritative for approval, revocation and current status.
export function membershipStatus(
  member: Member,
  today = clubToday(),
): MembershipStatus {
  if (
    member.status === "active" &&
    member.validUntil &&
    member.validUntil < today
  )
    return "expired";
  return member.status;
}

export function normalizePhone(value: string): string {
  let phone = value.replace(/[\s()\-]/g, "");
  if (/^04[0-9]{8}$/.test(phone)) phone = `+61${phone.slice(1)}`;
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone))
    throw new Error(
      "Enter your phone number with a country code, e.g. +61 412 345 678.",
    );
  return phone;
}

export function normalizeAustralianMobile(value: string): string {
  const compact = value.replace(/[\s()\-]/g, "");
  // Accept the international equivalent too, since phone autofill may supply it.
  if (!/^(04[0-9]{8}|\+614[0-9]{8})$/.test(compact))
    throw new Error(
      "Enter a 10-digit Australian mobile number starting with 04.",
    );
  return normalizePhone(compact);
}

export function httpsUrl(value: string): string | null {
  if (!value.trim()) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Enter a complete https:// link.");
  }
  if (
    url.protocol !== "https:" ||
    !url.hostname ||
    url.username ||
    url.password
  )
    throw new Error("Use an https:// link without a username or password.");
  return url.href;
}
