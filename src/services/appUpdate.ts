import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import * as InAppUpdates from "expo-in-app-updates";
import { getSupabase } from "./supabase";
import {
  isBelowMinimum,
  nudgeDue,
  parseVersionCode,
  PLAY_STORE_URL,
} from "../utils/appUpdate";

const LAST_NUDGE = "nearry.update.lastNudge";
const native = () =>
  (Platform.OS === "android" || Platform.OS === "ios") && !__DEV__;

export type RequiredUpdate = { required: boolean; message: string };

/**
 * Is this build below the minimum set in Supabase (the emergency switch)?
 * Any failure means "no": a network hiccup must never lock people out.
 */
export async function checkRequiredUpdate(): Promise<RequiredUpdate> {
  const none = { required: false, message: "" };
  if (!native()) return none;
  const db = getSupabase();
  if (!db) return none;
  try {
    const { data, error } = await db.rpc("get_app_release_config", {
      p_platform: Platform.OS,
    });
    if (error || !data) return none;
    const current = parseVersionCode(Application.nativeBuildVersion);
    if (!isBelowMinimum(current, data.min_version_code)) return none;
    return {
      required: true,
      message: typeof data.message === "string" ? data.message : "",
    };
  } catch {
    return none;
  }
}

/**
 * Google Play's own "update available" prompt (flexible: downloads while the
 * app stays usable, then restarts into the new version). At most every 3 days.
 */
export async function nudgeStoreUpdate(): Promise<void> {
  if (Platform.OS !== "android" || __DEV__) return;
  try {
    if (!nudgeDue(await AsyncStorage.getItem(LAST_NUDGE))) return;
    const info = await InAppUpdates.checkForUpdate();
    if (!info.updateAvailable) return;
    if (info.updateInProgress) {
      await InAppUpdates.startUpdate(false);
      return;
    }
    if (!info.flexibleAllowed) return;
    await AsyncStorage.setItem(LAST_NUDGE, new Date().toISOString());
    await InAppUpdates.startUpdate(false);
  } catch {
    // Not installed from Play (e.g. a test APK) or Play is unavailable.
  }
}

/** For "Update now" on the required-update screen. */
export async function openRequiredUpdate(): Promise<void> {
  if (Platform.OS === "android") {
    try {
      if (await InAppUpdates.startUpdate(true)) return;
    } catch {
      // Fall back to the store page.
    }
    await Linking.openURL(PLAY_STORE_URL);
    return;
  }
  try {
    if (await InAppUpdates.startUpdate()) return;
  } catch {
    // Nothing to open yet.
  }
}
