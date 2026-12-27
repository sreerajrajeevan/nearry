import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import { getSupabase } from "./supabase";
import {
  isBelowMinimum,
  nudgeDue,
  parseVersionCode,
  PLAY_STORE_URL,
  updateStoreUrl,
} from "../utils/appUpdate";

const LAST_NUDGE = "nearry.update.lastNudge";

type InAppUpdatesModule = typeof import("expo-in-app-updates");
/**
 * Loaded only when used, and only where the native part is in the build:
 * its iPhone part needs iOS 16.4, so iPhone builds leave it out, and a
 * plain import would stop the app at launch.
 */
function inAppUpdates(): InAppUpdatesModule | null {
  try {
    return require("expo-in-app-updates") as InAppUpdatesModule;
  } catch {
    return null;
  }
}
const native = () =>
  (Platform.OS === "android" || Platform.OS === "ios") && !__DEV__;

export type RequiredUpdate = { required: boolean; message: string };

/**
 * Is this build below the minimum set in Supabase (the emergency switch)?
 * Any failure means "no": a network hiccup must never lock people out.
 */
export async function checkRequiredUpdate(): Promise<RequiredUpdate> {
  const none = { required: false, message: "" };
  if (
    !native() ||
    !updateStoreUrl(Platform.OS, process.env.EXPO_PUBLIC_IOS_APP_STORE_URL)
  )
    return none;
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
    const InAppUpdates = inAppUpdates();
    if (!InAppUpdates) return;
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
      if (await inAppUpdates()?.startUpdate(true)) return;
    } catch {
      // Fall back to the store page.
    }
    await Linking.openURL(PLAY_STORE_URL);
    return;
  }
  const url = updateStoreUrl(
    Platform.OS,
    process.env.EXPO_PUBLIC_IOS_APP_STORE_URL,
  );
  if (!url) throw new Error("The App Store update link is not available yet.");
  await Linking.openURL(url);
}
