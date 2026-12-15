/**
 * The last thing each screen showed, kept in memory for this app session.
 * Screens draw it at once and refresh quietly behind it, instead of showing
 * placeholders on every visit. Cleared when the account changes.
 */
const LIMIT = 120;
const entries = new Map<string, unknown>();
let generation = 0;

export function readScreenCache<T>(key: string): T | undefined {
  if (!entries.has(key)) return undefined;
  const value = entries.get(key) as T;
  // Most recently used last, so the oldest is dropped first.
  entries.delete(key);
  entries.set(key, value);
  return value;
}

export function writeScreenCache<T>(key: string, value: T, since = generation) {
  // A fetch that started before a sign-out must not refill the cache.
  if (since !== generation) return;
  entries.delete(key);
  entries.set(key, value);
  while (entries.size > LIMIT) entries.delete(entries.keys().next().value!);
}

/** Mark the start of a fetch; pass the result to writeScreenCache. */
export function screenCacheGeneration() {
  return generation;
}

export function clearScreenCache() {
  generation++;
  entries.clear();
}
