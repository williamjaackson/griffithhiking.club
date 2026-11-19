import type { MemberProfile, ProfileValues } from "../domain/member-profile";
import { database } from "./supabase";
export async function updateMemberProfile(
  profile: MemberProfile,
  values: ProfileValues,
) {
  if (!profile.editVersion) throw new Error("Admin access required.");
  const { error } = await database().rpc("update_member_profile", {
    target_member: profile.id,
    full_name: values.name,
    phone_number: values.phone,
    contact_name: values.contact?.name ?? null,
    contact_relationship: values.contact?.relationship ?? null,
    contact_phone: values.contact?.phone ?? null,
    bio_text: values.bio,
    expected_version: profile.editVersion,
    new_role: values.role ?? null,
  });
  if (error) throw new Error(error.message || "Profile couldn’t be saved.");
}
