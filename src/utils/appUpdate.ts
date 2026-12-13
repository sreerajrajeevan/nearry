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
