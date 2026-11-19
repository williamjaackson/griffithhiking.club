import type { MemberRole } from "./member-role.ts";
import type { MemberSummary } from "./club.ts";
import type { PassPublicKey } from "./pass-credential.ts";
import type { CheckInReceipt } from "./checkin-credential.ts";
export interface PreparedHike {
  id: string;
  permit: string;
  preparedAt: number;
  expiresAt: number;
  event: {
    id: string;
    title: string;
    start: string;
    kind: "hike" | "trip" | "social" | "meeting";
    distanceKm: number | null;
  };
  keys: PassPublicKey[];
  revokedPasses: string[];
  members: (MemberSummary & { number: string })[];
  receipts: CheckInReceipt[];
  checkouts?: CheckInReceipt[];
  removals?: Omit<CheckInRemoval, "status">[];
  checkoutRemovals?: Omit<CheckInRemoval, "status">[];
}
export interface StoredCheckIn {
  receipt: CheckInReceipt;
  memberId: string;
  avatarSeed?: string;
  avatarRole?: MemberRole;
  eventId: string;
  status: "pending" | "synced" | "rejected";
  error?: string;
}
export interface CheckInRemoval {
  id: string;
  eventId: string;
  memberId: string;
  at: number;
  status: "pending" | "synced" | "rejected";
  error?: string;
}
export interface SavedPass {
  barcode: string;
  keys: PassPublicKey[];
  expiresAt: number;
}

export function canCheckIn(
  member: MemberSummary | null,
  event: { organiser: MemberSummary | null } | null,
): boolean {
  return Boolean(
    member &&
    (member.isOfficer ||
      member.role === "admin" ||
      member.role === "manager" ||
      event?.organiser?.id === member.id),
  );
}
export function preferredCheckIn(
  a: StoredCheckIn | undefined,
  b: StoredCheckIn,
): StoredCheckIn {
  if (!a) return b;
  if (a.status === "synced") return a;
  if (b.status === "synced") return b;
  if (a.receipt.at !== b.receipt.at) return a.receipt.at < b.receipt.at ? a : b;
  return a.receipt.id.localeCompare(b.receipt.id) <= 0 ? a : b;
}

export type AttendanceMode = "check-in" | "check-out";
export function stillOut(
  checkins: StoredCheckIn[],
  checkouts: StoredCheckIn[],
) {
  return checkins.filter(
    (record) =>
      record.status !== "rejected" &&
      !checkouts.some(
        (out) =>
          out.status !== "rejected" &&
          out.eventId === record.eventId &&
          out.memberId === record.memberId &&
          out.receipt.at >= record.receipt.at,
      ),
  );
}
export function preferredCheckOut(
  a: StoredCheckIn | undefined,
  b: StoredCheckIn,
): StoredCheckIn {
  if (!a || a.status === "rejected") return b;
  if (b.status === "rejected") return a;
  if (a.receipt.at !== b.receipt.at) return a.receipt.at > b.receipt.at ? a : b;
  if (a.receipt.id === b.receipt.id) return b.status === "synced" ? b : a;
  return a.receipt.id.localeCompare(b.receipt.id) <= 0 ? a : b;
}
