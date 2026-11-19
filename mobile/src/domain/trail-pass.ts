import QRCode from "qrcode";
import type { Member } from "./club.ts";

// Keep the existing trailhead scanner's URL fragment format. The payload is
// check-in data, not proof of active membership or an authentication credential.
export function memberPassLink(
  member: Pick<Member, "name" | "phone" | "number">,
): string {
  const parts = member.name.trim().split(/\s+/);
  const firstName = parts.shift() ?? "";
  const details = new URLSearchParams({
    f: firstName,
    l: parts.join(" "),
    s: "",
    p: member.phone?.replace(/^\+61(?=4\d{8}$)/, "0") ?? "",
    m: member.number,
  });
  return `https://griffithhiking.club/#${details}`;
}

export function qrImageUri(value: string): string {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
  const edge = modules.size + 8;
  const cells: string[] = [];
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (modules.data[y * modules.size + x])
        cells.push(`M${x + 4} ${y + 4}h1v1h-1z`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${edge}" height="${edge}" viewBox="0 0 ${edge} ${edge}" shape-rendering="crispEdges"><rect width="${edge}" height="${edge}" fill="#fff"/><path d="${cells.join("")}" fill="#000"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
