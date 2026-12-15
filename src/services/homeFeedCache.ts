import AsyncStorage from "@react-native-async-storage/async-storage";
import { usableHomeFeed, type SavedHomeFeed } from "../utils/homeFeed";

// Plan cards anyone signed in can see; never messages or private details.
const KEY = "nearry.homeFeed.v1";

export async function readHomeFeed<F>(
  accountId: string | null,
  scope: string,
): Promise<F | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw
      ? usableHomeFeed<F>(JSON.parse(raw), accountId, scope, Date.now())
      : null;
  } catch {
    return null;
  }
}

export async function saveHomeFeed<F>(
  accountId: string,
  scope: string,
  feed: F,
): Promise<void> {
  const saved: SavedHomeFeed<F> = {
    version: 1,
    accountId,
    scope,
    savedAt: Date.now(),
    feed,
  };
  await AsyncStorage.setItem(KEY, JSON.stringify(saved)).catch(() => {});
}

export function forgetHomeFeed(): Promise<void> {
  return AsyncStorage.removeItem(KEY);
}
