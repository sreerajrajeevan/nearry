import type { Profile } from "../services/mappers";

/** The last profile this phone loaded, so the app can open without waiting. */
export type SavedProfile = { version: 1; savedAt: number; profile: Profile };

/** Older than this, open the normal way and wait for a fresh profile. */
export const SAVED_PROFILE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A saved profile the app may open with: the same signed-in account, not
 * too old, and an account that was fully set up and in good standing (any
 * other state waits for the server, so no screen is skipped by mistake).
 */
export function usableSavedProfile(
  saved: unknown,
  userId: string,
  ready: (profile: Profile) => boolean,
  now: number,
): Profile | null {
  if (!saved || typeof saved !== "object") return null;
  const s = saved as Partial<SavedProfile>;
  const p = s.profile;
  if (s.version !== 1 || !p || typeof p !== "object") return null;
  if (p.id !== userId) return null;
  if (typeof s.savedAt !== "number") return null;
  if (now - s.savedAt > SAVED_PROFILE_MAX_AGE_MS || s.savedAt > now + 60_000)
    return null;
  if (!p.roleSelected || p.suspendedAt || p.deletionRequestedAt) return null;
  return ready(p) ? p : null;
}

/**
 * A failure of the connection (slow, offline, cut off) rather than an
 * answer from the server. Only then does the app keep its saved profile.
 */
export function isConnectionFailure(error: unknown): boolean {
  const text =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error ?? "");
  return /network request failed|failed to fetch|took too long|timed? ?out|offline|no internet|connection|load failed|aborted|request cancelled/i.test(
    text,
  );
}
