// The visible page owns the highlight. Navigation commits only at a settled
// page; an old native animation callback must not override a newer tab tap.
export function visibleTab(offset: number, width: number, count: number) {
  return Math.max(
    0,
    Math.min(count - 1, Math.round(offset / Math.max(width, 1))),
  );
}
export function settledTab(
  offset: number,
  width: number,
  count: number,
  target: number | null,
) {
  const index = visibleTab(offset, width, count);
  if (Math.abs(offset - index * width) > 2) return null;
  return target !== null && index !== target ? null : index;
}
