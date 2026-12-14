import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import { linkFromInstallReferrer } from "../utils/shareLink";
import { withDeadline } from "../utils/deadline";

const CHECKED = "nearry.installReferrer.checked.v1";

/**
 * The plan link this install came from (Android, installed from a shared
 * Nearry link), read once per install. Null for everyone else.
 */
export async function installReferrerLink(): Promise<string | null> {
  if (Platform.OS !== "android") return null;
  try {
    if (await AsyncStorage.getItem(CHECKED)) return null;
    let referrer: string | null = null;
    try {
      referrer = await withDeadline(
        Application.getInstallReferrerAsync(),
        5000,
      );
    } catch {
      // Not installed from Play, or Play is unavailable: nothing to follow.
    }
    await AsyncStorage.setItem(CHECKED, new Date().toISOString());
    return linkFromInstallReferrer(referrer);
  } catch {
    return null;
  }
}
