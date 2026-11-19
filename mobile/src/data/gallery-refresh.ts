const listeners = new Set<(event: string) => void>();
export function refreshGallery(event: string) {
  for (const listener of listeners) listener(event);
}
export function onGalleryRefresh(listener: (event: string) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
