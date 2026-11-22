import structuredClonePolyfill from "@ungap/structured-clone";
import { Avatar, Style } from "@dicebear/core";
import gaze from "@dicebear/styles/gaze.json" with { type: "json" };
import { accessoryDataUri, type AvatarRole } from "./avatar-accessory.ts";

// DiceBear clones JSON definitions/options. Hermes versions without the browser
// structuredClone API use the standards-compatible fallback, never a network API.
if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = (value, options) => {
    if (options?.transfer?.length)
      throw new Error(
        "Transfer is unavailable in this structuredClone fallback.",
      );
    return structuredClonePolyfill(value);
  };
}
const style = new Style(gaze);
const cache = new Map<string, LocalAvatar>();
export interface LocalAvatar {
  uri: string;
  xml: string;
  accessories: Record<Exclude<AvatarRole, "default">, string | null>;
}
export function localAvatar(seed: string): LocalAvatar | null {
  if (!/^[0-9a-f]{64}$/.test(seed)) return null;
  const cached = cache.get(seed);
  if (cached) return cached;
  const avatar = new Avatar(style, {
    seed,
    size: 256,
    backgroundColor: ["e3e6d8"],
    animationVariant: ["none"],
  });
  const metadata = avatar.toJSON();
  const result: LocalAvatar = {
    uri: avatar.toDataUri(),
    xml: avatar.toString(),
    accessories: {
      admin: accessoryDataUri(metadata, "admin"),
      manager: accessoryDataUri(metadata, "manager"),
      priority: accessoryDataUri(metadata, "priority"),
    },
  };
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  cache.set(seed, result);
  return result;
}
