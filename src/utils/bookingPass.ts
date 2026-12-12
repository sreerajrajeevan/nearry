/** What the customer's QR code contains. */
export const passQrValue = (code: string) => `nearry-pass:${code}`;

/**
 * Turns scanned or typed text into a pass code ("NR-XXXXXX"), or null when it
 * clearly isn't one. The server normalises again, so this only filters junk
 * (other QR codes) before a network call.
 */
export function parsePassCode(text: string): string | null {
  const clean = text
    .toUpperCase()
    .replace(/\s/g, "")
    .replace(/^NEARRY-?PASS:/, "");
  const code = clean.startsWith("NR-") ? clean : `NR-${clean}`;
  return /^NR-[A-Z0-9]{6}$/.test(code) ? code : null;
}

export type CheckInResult = {
  result:
    | "checked_in"
    | "already"
    | "wrong_time"
    | "cancelled"
    | "not_confirmed"
    | "other_business"
    | "not_found";
  bookingId?: string;
  code?: string;
  customerName?: string;
  partySize?: number;
  offerTitle?: string;
  startsAt?: string;
  endsAt?: string;
  checkedInAt?: string;
};

/** Headline and tone for a check-in result. */
export function checkInHeadline(r: CheckInResult): {
  title: string;
  tone: "good" | "warn" | "bad";
} {
  switch (r.result) {
    case "checked_in":
      return { title: "Checked in", tone: "good" };
    case "already":
      return { title: "Already checked in", tone: "warn" };
    case "wrong_time":
      return { title: "Not this booking's time", tone: "warn" };
    case "cancelled":
      return { title: "Booking cancelled", tone: "bad" };
    case "not_confirmed":
      return { title: "Not confirmed yet", tone: "warn" };
    case "other_business":
      return { title: "This pass isn't for your business", tone: "bad" };
    default:
      return { title: "Pass not found", tone: "bad" };
  }
}
