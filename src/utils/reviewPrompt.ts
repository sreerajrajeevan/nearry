/** When to ask for a Play Store rating: after a good moment, rarely. */
export const REVIEW_MIN_ACCOUNT_DAYS = 3;
export const REVIEW_EVERY_DAYS = 90;
const DAY = 86_400_000;

export function reviewPromptDue(input: {
  accountCreatedAt: string | null | undefined;
  lastAskedAt: string | null | undefined;
  hadGoodMoment: boolean;
  now?: Date;
}): boolean {
  const now = (input.now ?? new Date()).getTime();
  const created = Date.parse(input.accountCreatedAt ?? "");
  if (!input.hadGoodMoment || !Number.isFinite(created)) return false;
  if (now - created < REVIEW_MIN_ACCOUNT_DAYS * DAY) return false;
  const last = Date.parse(input.lastAskedAt ?? "");
  return !Number.isFinite(last) || now - last >= REVIEW_EVERY_DAYS * DAY;
}
