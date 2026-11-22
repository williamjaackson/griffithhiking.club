import type { EmergencyContact } from "./emergency-contact";
import type { MemberSummary } from "./club";
export type MemberProfile = Omit<MemberSummary, "isOfficer"> & {
  email: string | null;
  bio: string;
  nameLocked?: boolean;
  managedName?: string | null;
  editVersion?: string;
  stats: { hikes: number; distanceKm: number; longestHikeKm: number };
  position: { rank: number; tied: boolean } | null;
  phone?: string | null;
  emergencyContact?: {
    name: string;
    relationship: string;
    phone: string;
  } | null;
};

export type ProfileValues = {
  name: string;
  phone: string | null;
  contact: EmergencyContact | null;
  bio: string;
  role?: MemberSummary["role"];
};
