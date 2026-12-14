import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as StoreReview from "expo-store-review";
import { getSupabase } from "./supabase";
import { reviewPromptDue } from "../utils/reviewPrompt";

const lastAskedKey = (userId: string) => `nearry.reviewAsked.${userId}`;

/** Someone joined one of their plans, or they joined someone else's. */
async function hadGoodMoment(): Promise<boolean> {
  const db = getSupabase();
  if (!db) return false;
  // Row security limits this to requests the person is part of: theirs, or
  // ones for plans they host.
  const { count, error } = await db
    .from("join_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "approved");
  return !error && (count ?? 0) > 0;
}

/**
 * Google Play's own "rate this app" card, after a good moment, at most once
 * every 90 days. Play may still decide not to show it.
 */
export async function maybeAskForReview(profile: {
  id: string;
  createdAt: string;
}): Promise<void> {
  if (Platform.OS !== "android" || __DEV__) return;
  try {
    const key = lastAskedKey(profile.id);
    const lastAskedAt = await AsyncStorage.getItem(key);
    const cheap = reviewPromptDue({
      accountCreatedAt: profile.createdAt,
      lastAskedAt,
      hadGoodMoment: true,
    });
    if (!cheap || !(await StoreReview.isAvailableAsync())) return;
    if (
      !reviewPromptDue({
        accountCreatedAt: profile.createdAt,
        lastAskedAt,
        hadGoodMoment: await hadGoodMoment(),
      })
    )
      return;
    await AsyncStorage.setItem(key, new Date().toISOString());
    await StoreReview.requestReview();
  } catch {
    // Never worth an error message.
  }
}
