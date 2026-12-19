/**
 * Client-side input validation. Mirrors the database CHECK constraints so
 * bad input is caught before it ever leaves the phone. Every rule here has
 * a server-side counterpart in supabase/migrations.
 */

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function isValidOtp(code: string): boolean {
  // Supabase supports configurable email OTP lengths from 6 to 10 digits.
  // The server decides the required length and verifies the complete token.
  return /^\d{6,10}$/.test(code.trim());
}

export function isValidDisplayName(name: string): boolean {
  const t = name.trim();
  return t.length >= 2 && t.length <= 40;
}

export type PostDraft = {
  title: string;
  description: string;
  startsAt: Date | null;
  expiresAt?: Date | null;
  vacancies: number;
  costCents?: number;
};

/** Returns a human-readable error, or null when the draft is valid. */
export function validatePostDraft(
  d: PostDraft,
  now: Date = new Date(),
): string | null {
  if (d.title.trim().length < 4)
    return "Give your activity a title (min 4 characters).";
  if (d.title.trim().length > 80)
    return "Title is too long (max 80 characters).";
  if (d.description.trim().length < 10)
    return "Add a few more details (min 10 characters).";
  if (d.description.trim().length > 1000)
    return "Description is too long (max 1000 characters).";
  if (!d.startsAt || Number.isNaN(d.startsAt.getTime()))
    return "Pick a date and time.";
  if (d.startsAt.getTime() <= now.getTime() + 15 * 60 * 1000)
    return "Start time must be at least 15 minutes in the future.";
  if (d.expiresAt) {
    if (Number.isNaN(d.expiresAt.getTime())) return "Expiry date is invalid.";
    if (d.expiresAt.getTime() <= now.getTime())
      return "Expiry must be in the future.";
    if (d.expiresAt.getTime() >= d.startsAt.getTime())
      return "Expiry must be before the start time.";
  }
  if (!Number.isInteger(d.vacancies) || d.vacancies < 1 || d.vacancies > 100)
    return "Vacancies must be between 1 and 100.";
  if (
    d.costCents !== undefined &&
    (!Number.isInteger(d.costCents) || d.costCents < 0)
  )
    return "Cost must be a non-negative whole amount.";
  return null;
}

export function isValidBusinessName(name: string): boolean {
  const t = name.trim();
  return t.length >= 2 && t.length <= 80;
}

export type OfferDraft = {
  walkIn?: boolean;
  maxRedemptions?: number | null;
  pricePerYear?: boolean;
  title: string;
  description: string;
  discountPct?: number | null;
  priceCents?: number | null;
  startsAt: string;
  endsAt: string;
  slotCapacity: number;
  slotMinutes?: number;
  resourceKey?: string;
  coverPhotoUrl?: string | null;
  isSpotlight?: boolean;
  /** Confirm bookings as soon as they are made. */
  autoConfirm?: boolean;
};

/**
 * Mirrors the offers CHECK constraints + guard rules:
 * future start, end after start, sane discount/price/capacity.
 */
export function validateOfferInput(
  input: OfferDraft,
  options: { allowStarted?: boolean } = {},
): string | null {
  if (input.title.trim().length < 4)
    return "Give the offer a title (min 4 characters).";
  if (input.title.trim().length > 80)
    return "Title is too long (max 80 characters).";
  if (input.description.trim().length > 1000)
    return "Description is too long (max 1000 characters).";
  if (input.description.trim().length < 10)
    return "Add a few more details (min 10 characters).";
  const starts = new Date(input.startsAt).getTime();
  const ends = new Date(input.endsAt).getTime();
  if (Number.isNaN(starts) || Number.isNaN(ends))
    return "Start/end times are invalid.";
  if (!input.walkIn && !options.allowStarted && starts <= Date.now())
    return "Start time must be in the future.";
  if (ends <= Date.now()) return "This offer has ended.";
  if (ends <= starts) return "End time must be after the start time.";
  if (
    input.discountPct != null &&
    (!Number.isInteger(input.discountPct) ||
      input.discountPct < 0 ||
      input.discountPct > 90)
  )
    return "Discount must be between 0 and 90%.";
  if (
    input.priceCents != null &&
    (!Number.isInteger(input.priceCents) || input.priceCents < 0)
  )
    return "Enter a valid price of zero or more.";
  if (input.priceCents != null && input.priceCents > 2_147_483_647)
    return "This price is too large. Enter a smaller amount.";
  if (input.walkIn) {
    if (input.pricePerYear && input.priceCents == null)
      return "Enter the annual membership price.";
    if (
      input.maxRedemptions != null &&
      (!Number.isInteger(input.maxRedemptions) ||
        input.maxRedemptions < 1 ||
        input.maxRedemptions > 10000)
    )
      return "Enter a total quantity between 1 and 10,000.";

    return ends - starts > 31 * 86400000 || ends - starts < 15 * 60000
      ? "Choose an offer validity period between 15 minutes and 31 days."
      : null;
  }
  if (
    !Number.isInteger(input.slotCapacity) ||
    input.slotCapacity < 1 ||
    input.slotCapacity > 500
  )
    return "Seats per slot must be between 1 and 500.";
  if (
    !Number.isInteger(input.slotMinutes ?? 60) ||
    (input.slotMinutes ?? 60) < 15 ||
    (input.slotMinutes ?? 60) > 480
  )
    return "Slot duration must be 15–480 minutes.";
  if (
    ends - starts < (input.slotMinutes ?? 60) * 60000 ||
    ends - starts > 31 * 86400000
  )
    return "Choose a booking window between one slot and 31 days.";
  if (
    input.resourceKey !== undefined &&
    (!input.resourceKey.trim() || input.resourceKey.length > 80)
  )
    return "Enter a resource name up to 80 characters.";
  return null;
}

/**
 * Validate the fields a live offer may change (title, description, price).
 * Skips start/end checks — the booking window is immutable once live and may
 * already be in the past.
 */
export function validateLiveOfferPatch(input: {
  title: string;
  description: string;
  discountPct?: number | null;
  priceCents?: number | null;
}): string | null {
  if (input.title.trim().length < 4)
    return "Give the offer a title (min 4 characters).";
  if (input.title.trim().length > 80)
    return "Title is too long (max 80 characters).";
  if (input.description.trim().length > 1000)
    return "Description is too long (max 1000 characters).";
  if (input.description.trim().length < 10)
    return "Add a few more details (min 10 characters).";
  if (
    input.discountPct != null &&
    (!Number.isInteger(input.discountPct) ||
      input.discountPct < 0 ||
      input.discountPct > 90)
  )
    return "Discount must be between 0 and 90%.";
  if (
    input.priceCents != null &&
    (!Number.isInteger(input.priceCents) || input.priceCents < 0)
  )
    return "Price cannot be negative.";
  return null;
}
