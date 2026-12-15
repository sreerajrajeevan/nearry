/**
 * Start loading something a moment before it is needed (a finger touching a
 * card), and hand that same load to the screen when it opens. A started load
 * is used once, and only while it is fresh.
 */
export function createPrefetch<T>(ttlMs: number, now: () => number = Date.now) {
  const started = new Map<string, { at: number; promise: Promise<T> }>();
  const fresh = (key: string) => {
    const hit = started.get(key);
    if (hit && now() - hit.at <= ttlMs) return hit;
    started.delete(key);
    return null;
  };
  return {
    /** Begin loading unless a fresh load for this key is already running. */
    warm(key: string, run: () => Promise<T>) {
      if (fresh(key)) return;
      const promise = run();
      // Nobody may ever take it; a failure here must not surface on its own.
      promise.catch(() => {});
      started.set(key, { at: now(), promise });
    },
    /** The warmed load if there is a fresh one, otherwise a new load. */
    take(key: string, run: () => Promise<T>): Promise<T> {
      const hit = fresh(key);
      started.delete(key);
      return hit ? hit.promise : run();
    },
  };
}
