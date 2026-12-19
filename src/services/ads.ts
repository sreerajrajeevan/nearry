import { Platform } from "react-native";
import { getSupabase } from "./supabase";
import { ADS_OFF, parseAdSettings, type AdSettings } from "../utils/ads";

/** The admin console's ads switch for this platform. Any failure means no ads. */
export async function fetchAdSettings(): Promise<AdSettings> {
  // iOS ads require a separate privacy review before enabling ad requests.
  if (Platform.OS !== "android") return ADS_OFF;
  const db = getSupabase();
  if (!db) return ADS_OFF;
  try {
    const { data, error } = await db.rpc("get_ad_settings", {
      p_platform: Platform.OS,
    });
    return error ? ADS_OFF : parseAdSettings(data);
  } catch {
    return ADS_OFF;
  }
}
