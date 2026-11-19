import type { MemberRole } from "./member-role.ts";
// Accessory seats follow Gaze 10.x's eleven head silhouettes (CC0 DiceBear style).
// The JSON endpoint reports the sampled transforms used by the matching PNG.
const seats: Record<string, { y: number; width: number }> = {
  circle: { y: 24, width: 36 },
  square: { y: 21, width: 38 },
  triangle: { y: 35, width: 28 },
  pentagon: { y: 29, width: 34 },
  hexagon: { y: 26, width: 36 },
  octagon: { y: 23, width: 36 },
  diamond: { y: 30, width: 32 },
  pill: { y: 29, width: 38 },
  column: { y: 23, width: 30 },
  egg: { y: 23, width: 32 },
  arch: { y: 24, width: 36 },
};

export function gazeUrl(seed: string, format: "png" | "json") {
  return `https://api.dicebear.com/10.x/gaze/${format}?seed=${encodeURIComponent(seed)}&size=256&backgroundColor=e3e6d8&animationVariant=none`;
}

export type AvatarRole = MemberRole;
export const avatarRoleLabels: Record<AvatarRole, string> = {
  admin: "Admin",
  manager: "Manager",
  priority: "Priority",
  default: "Member",
};

export function accessorySvg(
  metadata: unknown,
  role: AvatarRole,
): string | null {
  if (role === "default") return null;
  if (!metadata || typeof metadata !== "object" || !("options" in metadata))
    return null;
  const options = metadata.options;
  if (!options || typeof options !== "object") return null;
  const o = options as Record<string, unknown>;
  if (
    typeof o.shapeVariant !== "string" ||
    !Object.hasOwn(seats, o.shapeVariant)
  )
    return null;
  const seat = seats[o.shapeVariant];
  const values = [
    o.shapeRotate,
    o.shapeScale,
    o.shapeTranslateX,
    o.shapeTranslateY,
  ];
  if (!values.every((v) => typeof v === "number" && Number.isFinite(v)))
    return null;
  const [rotation, scale, x, y] = values as number[];
  if (
    Math.abs(rotation) > 360 ||
    scale <= 0 ||
    scale > 2 ||
    Math.abs(x) > 100 ||
    Math.abs(y) > 100
  )
    return null;
  const stroke =
    'stroke="#0f172a" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"';
  const headwear = (path: string, fill: string) =>
    `<g transform="translate(50 ${seat.y}) scale(${seat.width / 36} 1)"><path d="${path}" fill="${fill}" ${stroke}/></g>`;
  const shape =
    role === "admin"
      ? headwear("M-16 0-18-15-7-8 0-18 7-8 18-15 16 0Q0 3-16 0Z", "#fbb271")
      : role === "manager"
        ? headwear(
            "M-27 0Q-26-3-17-4L-12-19Q-10-22-6-20L0-16 6-20Q10-22 12-19L17-4Q26-3 27 0Q25 6 0 7Q-25 6-27 0Z",
            "#9bd78d",
          )
        : role === "priority"
          ? `<g transform="translate(78 26)"><path d="M-1-14H11L3-2H11L-8 17-3 3H-11Z" fill="#d8b1fb" ${stroke}/></g>`
          : null;
  if (!shape) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 100 100"><g transform="rotate(${rotation} 50 50) translate(${x} ${y}) translate(50 50) scale(${scale}) translate(-50 -50)">${shape}</g></svg>`;
}

export function accessoryDataUri(
  metadata: unknown,
  role: AvatarRole,
): string | null {
  const svg = accessorySvg(metadata, role);
  return svg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    : null;
}

// The same artwork, cropped and upright for compact role controls.
export function accessoryIconSvg(role: AvatarRole): string | null {
  const svg = accessorySvg(
    {
      options: {
        shapeVariant: "circle",
        shapeRotate: 0,
        shapeScale: 1,
        shapeTranslateX: 0,
        shapeTranslateY: 0,
      },
    },
    role,
  );
  const boxes = {
    admin: "28 3 44 26",
    manager: "20 0 60 35",
    priority: "63 9 32 38",
  };
  return svg && role !== "default"
    ? svg.replace('viewBox="0 0 100 100"', `viewBox="${boxes[role]}"`)
    : null;
}
