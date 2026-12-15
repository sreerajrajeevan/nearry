/** The last Home feed, saved on the phone so the next open draws at once. */
export type SavedHomeFeed<F> = {
  version: 1;
  accountId: string;
  scope: string;
  savedAt: number;
  feed: F;
};

/** Older than this, a saved feed is likely full of plans that have passed. */
export const HOME_FEED_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** The saved feed, only for the same account and the same place and filters. */
export function usableHomeFeed<F>(
  saved: unknown,
  accountId: string | null,
  scope: string,
  now: number,
): F | null {
  if (!accountId || !saved || typeof saved !== "object") return null;
  const s = saved as Partial<SavedHomeFeed<F>>;
  if (s.version !== 1 || s.accountId !== accountId || s.scope !== scope)
    return null;
  if (typeof s.savedAt !== "number" || now - s.savedAt > HOME_FEED_MAX_AGE_MS)
    return null;
  if (s.savedAt > now + 60_000) return null;
  return s.feed ?? null;
}
