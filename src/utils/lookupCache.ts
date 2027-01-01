/**
 * Small values looked up by id (a plan's cover photo, a person's picture)
 * that many lists ask for again and again. Remembered for a short while,
 * including "none", so a refresh only asks the server for ids it has not
 * seen recently.
 */
export function createLookupCache<V>(
  ttlMs: number,
  now: () => number = Date.now,
  limit = 2_000,
) {
  const entries = new Map<string, { at: number; value: V | null }>();
  return {
    /** Values for ids, fetching only the ones not known or gone stale. */
    async getMany(
      ids: string[],
      fetchMissing: (ids: string[]) => Promise<Map<string, V>>,
    ): Promise<Map<string, V>> {
      const unique = [...new Set(ids)];
      const t = now();
      const missing = unique.filter((id) => {
        const hit = entries.get(id);
        return !hit || t - hit.at > ttlMs;
      });
      if (missing.length) {
        // A failed lookup is not remembered: the next refresh tries again.
        const found = await fetchMissing(missing);
        const at = now();
        for (const id of missing)
          entries.set(id, { at, value: found.get(id) ?? null });
        while (entries.size > limit)
          entries.delete(entries.keys().next().value!);
      }
      const result = new Map<string, V>();
      for (const id of unique) {
        const value = entries.get(id)?.value;
        if (value != null) result.set(id, value);
      }
      return result;
    },
    forget(id?: string) {
      if (id === undefined) entries.clear();
      else entries.delete(id);
    },
  };
}
