import type { EventOrganiser } from "../domain/club";
import { accountRole } from "../domain/member-role";
import type { Database } from "./database.types";
import { database } from "./supabase";

type OrganiserRow =
  Database["public"]["Functions"]["organiser_options"]["Returns"][number];
export function toOrganiser(row: OrganiserRow): EventOrganiser {
  const isOfficer = row.role === "admin";
  return {
    id: row.id,
    name: row.name,
    avatarSeed: row.avatar_seed,
    isOfficer,
    role: accountRole(row.role, isOfficer),
  };
}
export async function searchOrganisers(
  query: string,
): Promise<EventOrganiser[]> {
  const { data, error } = await database().rpc("organiser_options", {
    search_query: query.trim(),
  });
  if (error) throw error;
  return (data ?? []).map(toOrganiser);
}
