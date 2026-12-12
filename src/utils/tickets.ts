/**
 * Spare tickets: someone who can't use their movie or event tickets passes
 * them on, free or for at most what they paid. Nearry never takes payment;
 * the two people settle it in chat.
 */
import { formatRupees } from "./offerPrice";

export type TicketKind = "movie" | "event";
export type TicketStatus = "open" | "given" | "withdrawn";
export type TicketRequestStatus =
  "pending" | "approved" | "declined" | "cancelled";

export const TICKET_KINDS: { key: TicketKind; label: string; emoji: string }[] =
  [
    { key: "movie", label: "Movie", emoji: "🎬" },
    { key: "event", label: "Event", emoji: "🎤" },
  ];
export const MAX_TICKETS = 10;
/** ₹1,00,000 per ticket, in paise. */
export const MAX_TICKET_PRICE_CENTS = 10_000_000;
export const PAY_AFTER_TICKET =
  "Pay only after you receive the ticket. Nearry never asks for payment.";

export type TicketRequest = {
  id: string;
  requesterId: string;
  name: string;
  avatarUrl?: string;
  count: number;
  note: string;
  status: TicketRequestStatus;
  createdAt: string;
};

export type TicketListing = {
  id: string;
  kind: TicketKind;
  title: string;
  venueName: string;
  latitude: number;
  longitude: number;
  placeId?: string;
  startsAt: string;
  quantity: number;
  remaining: number;
  priceCents: number;
  note: string;
  status: TicketStatus;
  createdAt: string;
  isMine: boolean;
  owner: { id: string; name: string; avatarUrl?: string };
  myRequest?: {
    id: string;
    count: number;
    note: string;
    status: TicketRequestStatus;
  };
  distanceKm?: number;
  /** Owner only. */
  requests?: TicketRequest[];
  /** Owner's Activity list only. */
  pendingCount?: number;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function toTicketListing(row: Record<string, any>): TicketListing {
  const owner = row.owner ?? {};
  const mine = row.my_request;
  return {
    id: str(row.id),
    kind: row.kind === "event" ? "event" : "movie",
    title: str(row.title),
    venueName: str(row.venue_name),
    latitude: num(row.lat),
    longitude: num(row.lng),
    placeId: row.place_id || undefined,
    startsAt: str(row.starts_at),
    quantity: num(row.quantity, 1),
    remaining: num(row.remaining),
    priceCents: num(row.price_cents),
    note: str(row.note),
    status: ["given", "withdrawn"].includes(row.status) ? row.status : "open",
    createdAt: str(row.created_at),
    isMine: row.is_mine === true,
    owner: {
      id: str(owner.id),
      name: str(owner.name).trim() || "Someone",
      avatarUrl: owner.avatar_url || undefined,
    },
    myRequest: mine
      ? {
          id: str(mine.id),
          count: num(mine.count, 1),
          note: str(mine.note),
          status: mine.status,
        }
      : undefined,
    distanceKm: row.distance_km == null ? undefined : num(row.distance_km),
    requests: Array.isArray(row.requests)
      ? row.requests.map((r: Record<string, any>) => ({
          id: str(r.id),
          requesterId: str(r.requester_id),
          name: str(r.name).trim() || "Someone",
          avatarUrl: r.avatar_url || undefined,
          count: num(r.count, 1),
          note: str(r.note),
          status: r.status,
          createdAt: str(r.created_at),
        }))
      : undefined,
    pendingCount:
      row.pending_count == null ? undefined : num(row.pending_count),
  };
}

export const ticketCountLabel = (n: number) =>
  `${n} ${n === 1 ? "ticket" : "tickets"}`;

/** "Free" or "₹180 each". */
export const ticketPriceLabel = (cents: number) =>
  cents > 0 ? `${formatRupees(cents)} each` : "Free";

/** "2 left", "All given", "Taken down", "Show started". */
export function ticketAvailability(
  t: Pick<TicketListing, "status" | "remaining" | "quantity" | "startsAt">,
  now = new Date(),
): string {
  if (t.status === "withdrawn") return "Taken down";
  if (t.status === "given" || t.remaining === 0) return "All given";
  if (new Date(t.startsAt).getTime() <= now.getTime()) return "Show started";
  return t.remaining === t.quantity
    ? ticketCountLabel(t.remaining)
    : `${t.remaining} of ${t.quantity} left`;
}

export const REQUEST_STATUS_LABELS: Record<TicketRequestStatus, string> = {
  pending: "Waiting for reply",
  approved: "Approved",
  declined: "Not given",
  cancelled: "Cancelled",
};

export type TicketDraft = {
  kind: TicketKind | null;
  title: string;
  venueName: string;
  location: { latitude: number; longitude: number; placeId?: string } | null;
  startsAt: Date | null;
  quantity: number;
  free: boolean;
  /** As typed, in rupees. */
  price: string;
  atOrBelowCost: boolean;
  note: string;
};

export const emptyTicketDraft = (): TicketDraft => ({
  kind: null,
  title: "",
  venueName: "",
  location: null,
  startsAt: null,
  quantity: 2,
  free: true,
  price: "",
  atOrBelowCost: false,
  note: "",
});

/** Rupees as typed -> paise, or null when it isn't a valid amount. */
export function parseTicketPrice(text: string): number | null {
  const t = text.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function ticketPriceCents(d: TicketDraft): number {
  return d.free ? 0 : (parseTicketPrice(d.price) ?? 0);
}

/** Same rules as the server, with friendlier wording. */
export function validateTicketDraft(
  d: TicketDraft,
  now = new Date(),
): string | null {
  if (!d.kind) return "Choose movie or event.";
  if (d.title.trim().length < 2) return "Add the movie or event name.";
  if (d.title.trim().length > 80) return "Keep the name under 80 characters.";
  if (!d.location || d.venueName.trim().length < 2)
    return "Choose the theatre or venue.";
  if (!d.startsAt) return "Pick the show date and time.";
  const ms = d.startsAt.getTime() - now.getTime();
  if (ms <= 10 * 60_000) return "Pick a show time that hasn't started yet.";
  if (ms > 60 * 86_400_000)
    return "Shows more than 60 days away can't be posted yet.";
  if (
    !Number.isInteger(d.quantity) ||
    d.quantity < 1 ||
    d.quantity > MAX_TICKETS
  )
    return `You can post 1 to ${MAX_TICKETS} tickets.`;
  if (!d.free) {
    const cents = parseTicketPrice(d.price);
    if (cents == null || cents <= 0) return "Enter the price per ticket.";
    if (cents > MAX_TICKET_PRICE_CENTS) return "Enter a price up to ₹1,00,000.";
    if (!d.atOrBelowCost) return "Confirm the price is not more than you paid.";
  }
  if (d.note.length > 300) return "Keep the note under 300 characters.";
  return null;
}
