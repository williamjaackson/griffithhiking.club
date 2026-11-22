import type { MemberSummary } from "./club";
export type RegistrationGroup = "confirmed" | "pending" | "declined";
export type EventRegistrant = MemberSummary & {
  status: RegistrationGroup;
  updatedAt: string;
};
export type EventRoster = {
  eventId: string;
  title: string;
  mode: "open" | "approval";
  counts: Record<RegistrationGroup, number>;
  members: Omit<EventRegistrant, "isOfficer">[];
};
