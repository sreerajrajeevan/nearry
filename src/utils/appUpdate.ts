/** How often Nearry may suggest a Play Store update (the store prompt itself). */
export const NUDGE_EVERY_DAYS = 3;
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.nearry.app";

/** "42" -> 42; anything else -> null. */
export function parseVersionCode(value: unknown): number | null {
  const n =
    typeof value === "number" ? value : Number(String(value ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Unknown versions are never blocked: a bad read must not lock people out. */
export function isBelowMinimum(
  current: number | null,
  minimum: unknown,
): boolean {
  const min = parseVersionCode(minimum);
  return current != null && min != null && current < min;
}

export function nudgeDue(
  lastIso: string | null | undefined,
  now = new Date(),
  days = NUDGE_EVERY_DAYS,
): boolean {
  const last = lastIso ? Date.parse(lastIso) : NaN;
  return !Number.isFinite(last) || now.getTime() - last >= days * 86_400_000;
}

/** No iPhone forced-update gate until Apple has assigned a real App Store URL. */
export function updateStoreUrl(
  platform: string,
  iosUrl?: string,
): string | null {
  if (platform === "android") return PLAY_STORE_URL;
  if (platform !== "ios" || !iosUrl?.trim()) return null;
  try {
    const url = new URL(iosUrl.trim());
    if (
      url.protocol !== "https:" ||
      url.hostname !== "apps.apple.com" ||
      url.username ||
      url.password ||
      url.port ||
      !/^\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id[1-9]\d{5,}\/?$/.test(url.pathname)
    )
      return null;
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}
