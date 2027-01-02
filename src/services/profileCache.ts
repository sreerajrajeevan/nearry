import { authStorage } from "./authStorage";
import type { Profile } from "./mappers";
import { usableSavedProfile, type SavedProfile } from "../utils/savedProfile";

// Kept with the sign-in in the phone's encrypted storage: it holds the
// account's name, age and business details.
const KEY = "nearry.profile.v1";

export async function readSavedProfile(
  userId: string,
  ready: (profile: Profile) => boolean,
): Promise<Profile | null> {
  try {
    const raw = await authStorage.getItem(KEY);
    return raw
      ? usableSavedProfile(JSON.parse(raw), userId, ready, Date.now())
      : null;
  } catch {
    return null;
  }
}

export async function saveProfile(profile: Profile): Promise<void> {
  const saved: SavedProfile = { version: 1, savedAt: Date.now(), profile };
  await authStorage.setItem(KEY, JSON.stringify(saved)).catch(() => {});
}

export async function forgetSavedProfile(): Promise<void> {
  await authStorage.removeItem(KEY).catch(() => {});
}
