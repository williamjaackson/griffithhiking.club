export type MemberRole = "admin" | "manager" | "priority" | "default";

// Presentation uses the server's account response. Registration permissions are
// independently checked by the database on every request.
export function accountRole(value: unknown, isAdmin = false): MemberRole {
  if (isAdmin) return "admin";
  return value === "manager" || value === "priority" ? value : "default";
}
export function memberRole(
  member: { role?: MemberRole; isOfficer: boolean } | null,
): MemberRole {
  return accountRole(member?.role, member?.isOfficer);
}
export function hasPriorityRegistration(
  member: { role?: MemberRole; isOfficer: boolean } | null,
): boolean {
  return memberRole(member) !== "default";
}

export function canViewMemberDirectory(
  member: { role?: MemberRole; isOfficer: boolean } | null,
): boolean {
  const role = memberRole(member);
  return role === "admin" || role === "manager";
}

export function canManageEventRegistrations(
  member: { role?: MemberRole; isOfficer: boolean } | null,
): boolean {
  const role = memberRole(member);
  return role === "admin" || role === "manager";
}

export function canEditEvents(
  member: { role?: MemberRole; isOfficer: boolean } | null,
): boolean {
  const role = memberRole(member);
  return role === "admin" || role === "manager";
}
