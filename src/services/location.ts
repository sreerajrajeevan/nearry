import * as Location from "expo-location";
import { withDeadline } from "../utils/deadline";

/**
 * Location service — milestone 2.
 * Wraps expo-location; currently exposes permission + last-known position.
 * Venue proximity queries will live in venues.ts.
 */
export type LatLng = { latitude: number; longitude: number };

export async function requestLocationPermission(): Promise<boolean> {
  const { status } = await withDeadline(
    Location.requestForegroundPermissionsAsync(),
    30_000,
    "Please enable location in your phone settings and try again.",
  );
  return status === "granted";
}

export async function getCurrentPosition(): Promise<LatLng | null> {
  try {
    const granted = await requestLocationPermission();
    if (!granted) return null;
    // A fix from the last few minutes is instant and plenty for "near me";
    // waiting for a fresh one can take several seconds.
    const recent = await withDeadline(
      Location.getLastKnownPositionAsync({
        maxAge: 5 * 60_000,
        requiredAccuracy: 500,
      }),
      1_500,
    ).catch(() => null);
    if (recent)
      return {
        latitude: recent.coords.latitude,
        longitude: recent.coords.longitude,
      };
    const pos = await withDeadline(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }),
      10_000,
      "Location is taking too long. Choose an area instead.",
    );
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return null;
  }
}

/**
 * Refreshes the position only when permission was already given: never
 * prompts. On Android a plain position request can open Google's "Location
 * Accuracy" dialog; the dialog pauses the app and dismissing it resumes it,
 * which re-runs this refresh, so it must never show that dialog. If the phone's
 * settings rule out a fresh fix, fall back to the last known position.
 */
export async function getPositionIfAllowed(): Promise<LatLng | null> {
  try {
    const { status } = await withDeadline(
      Location.getForegroundPermissionsAsync(),
      3_000,
    );
    if (status !== "granted") return null;
  } catch {
    return null;
  }
  try {
    const pos = await withDeadline(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
        mayShowUserSettingsDialog: false,
      }),
      10_000,
    );
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    try {
      const last = await withDeadline(
        Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000 }),
        3_000,
      );
      return last
        ? { latitude: last.coords.latitude, longitude: last.coords.longitude }
        : null;
    } catch {
      return null;
    }
  }
}

export { distanceKm } from "./locationDistance";
