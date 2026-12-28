import { Platform } from "react-native";
import mobileAds, {
  AdsConsent,
  AdsConsentPrivacyOptionsRequirementStatus,
} from "react-native-google-mobile-ads";

let ready: Promise<boolean> | null = null;

/**
 * Ask for consent where the law needs it (Google's own form, shown only in
 * the EEA, UK and similar regions), then start the SDK. Runs once, and only
 * when ads are switched on, so nothing ad-related happens while they're off.
 */
export function adsReady(): Promise<boolean> {
  if (Platform.OS !== "android") return Promise.resolve(false);
  ready ??= (async () => {
    try {
      const info = await AdsConsent.gatherConsent();
      if (!info.canRequestAds) return false;
      await mobileAds().initialize();
      return true;
    } catch {
      // Offline or the form failed to load: try again next time.
      ready = null;
      return false;
    }
  })();
  return ready;
}

/** People in consent regions must be able to change their choice later. */
export async function adPrivacyChoicesAvailable(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  try {
    const info = await AdsConsent.getConsentInfo();
    return (
      info.privacyOptionsRequirementStatus ===
      AdsConsentPrivacyOptionsRequirementStatus.REQUIRED
    );
  } catch {
    return false;
  }
}

export async function showAdPrivacyChoices(): Promise<void> {
  if (Platform.OS !== "android") return;
  await AdsConsent.showPrivacyOptionsForm();
}
