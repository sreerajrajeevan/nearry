/** Apple sends the person's name only on their very first Apple sign-in. */
export function appleDisplayName(
  name:
    | { givenName?: string | null; familyName?: string | null }
    | null
    | undefined,
): string | null {
  const full = [name?.givenName, name?.familyName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  return full || null;
}

/** True when the person closed Apple's sign-in sheet themselves. */
export function isAppleCancel(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "ERR_REQUEST_CANCELED" || code === "ERR_CANCELED";
}
