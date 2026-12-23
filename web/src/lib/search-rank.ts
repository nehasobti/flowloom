export function rankByLabel<T>(
  items: readonly T[],
  query: string,
  getLabel: (item: T) => string,
  limit?: number,
): T[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return limit === undefined ? [...items] : items.slice(0, limit);
  }
  const startsWith: T[] = [];
  const contains: T[] = [];
  for (const item of items) {
    const lower = getLabel(item).toLowerCase();
    if (lower.startsWith(normalized)) {
      startsWith.push(item);
    } else if (lower.includes(normalized)) {
      contains.push(item);
    }
  }
  const ranked = [...startsWith, ...contains];
  return limit === undefined ? ranked : ranked.slice(0, limit);
}
