import { httpsUrl } from "./club.ts";

// Preserve a shared map pin exactly; older named locations remain searchable.
export function meetingPointUrl(value: string): string | null {
  const point = value.trim();
  if (!point) return null;
  if (/^[a-z][a-z\d+.-]*:/i.test(point)) return httpsUrl(point);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(point)}`;
}
