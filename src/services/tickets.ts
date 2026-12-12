import { assertLive } from "./demoGuard";
import { getSupabase, isDemoMode, isSupabaseConfigured } from "./supabase";
import { distanceKm } from "./locationDistance";
import {
  TicketDraft,
  TicketListing,
  ticketPriceCents,
  toTicketListing,
  validateTicketDraft,
} from "../utils/tickets";

const useMock = () => {
  if (isDemoMode()) return true;
  if (!isSupabaseConfigured)
    throw new Error("Backend not configured. Choose demo mode to preview.");
  return false;
};

async function rpc<T>(name: string, params?: Record<string, unknown>) {
  const db = getSupabase();
  if (!db) throw new Error("Sign in to use spare tickets.");
  const { data, error } = await db.rpc(name, params);
  if (error) throw new Error(error.message);
  return data as T;
}

const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
/** Demo listings around Kakkanad, Kochi. */
function demoTickets(): TicketListing[] {
  return [
    {
      id: "demo-ticket-1",
      kind: "movie",
      title: "Night show · Malayalam thriller",
      venueName: "PVR Lulu Mall, Edappally",
      latitude: 10.0271,
      longitude: 76.3081,
      startsAt: hours(5),
      quantity: 2,
      remaining: 2,
      priceCents: 18000,
      note: "Recliner seats, row H. Friend dropped out.",
      status: "open",
      createdAt: hours(-2),
      isMine: false,
      owner: { id: "u2", name: "Anjali" },
    },
    {
      id: "demo-ticket-2",
      kind: "event",
      title: "Stand-up comedy night",
      venueName: "Kerala Fine Arts Hall",
      latitude: 9.9705,
      longitude: 76.2913,
      startsAt: hours(28),
      quantity: 1,
      remaining: 1,
      priceCents: 0,
      note: "Free to a good home 🙂",
      status: "open",
      createdAt: hours(-5),
      isMine: false,
      owner: { id: "u3", name: "Rahul" },
    },
    {
      id: "demo-ticket-3",
      kind: "movie",
      title: "Sunday matinee",
      venueName: "Cinepolis Centre Square",
      latitude: 9.9792,
      longitude: 76.2856,
      startsAt: hours(50),
      quantity: 3,
      remaining: 2,
      priceCents: 15000,
      note: "",
      status: "open",
      createdAt: hours(-1),
      isMine: true,
      owner: { id: "demo-user", name: "You" },
      requests: [
        {
          id: "demo-ticket-request-1",
          requesterId: "u4",
          name: "Meera",
          count: 1,
          note: "Can pick it up near Kaloor.",
          status: "approved",
          createdAt: hours(-0.5),
        },
        {
          id: "demo-ticket-request-2",
          requesterId: "u5",
          name: "Arjun",
          count: 2,
          note: "",
          status: "pending",
          createdAt: hours(-0.2),
        },
      ],
      pendingCount: 1,
    },
  ];
}

export async function listNearbyTickets(
  point: { latitude: number; longitude: number },
  radiusKm = 25,
): Promise<TicketListing[]> {
  if (useMock())
    return demoTickets()
      .map((t) => ({ ...t, distanceKm: distanceKm(point, t) }))
      .filter((t) => (t.distanceKm ?? 0) <= radiusKm)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const rows = await rpc<Record<string, unknown>[]>("list_nearby_tickets", {
    p_lat: point.latitude,
    p_lng: point.longitude,
    p_radius_km: radiusKm,
  });
  return (rows ?? []).map(toTicketListing);
}

export async function getTicketListing(
  id: string,
): Promise<TicketListing | null> {
  if (useMock()) return demoTickets().find((t) => t.id === id) ?? null;
  const row = await rpc<Record<string, unknown> | null>("get_ticket_listing", {
    p_id: id,
  });
  return row ? toTicketListing(row) : null;
}

export async function myTicketActivity(): Promise<{
  listings: TicketListing[];
  requests: TicketListing[];
}> {
  if (useMock()) {
    const all = demoTickets();
    return {
      listings: all.filter((t) => t.isMine),
      requests: [
        {
          ...all[1],
          myRequest: {
            id: "demo-my-request",
            count: 1,
            note: "",
            status: "pending",
          },
        },
      ],
    };
  }
  const data = await rpc<{ listings?: unknown[]; requests?: unknown[] }>(
    "list_my_ticket_activity",
  );
  return {
    listings: (data?.listings ?? []).map((r) =>
      toTicketListing(r as Record<string, unknown>),
    ),
    requests: (data?.requests ?? []).map((r) =>
      toTicketListing(r as Record<string, unknown>),
    ),
  };
}

export async function createTicketListing(draft: TicketDraft): Promise<string> {
  assertLive("post spare tickets");
  const err = validateTicketDraft(draft);
  if (err) throw new Error(err);
  const cents = ticketPriceCents(draft);
  return rpc<string>("create_ticket_listing", {
    p: {
      kind: draft.kind,
      title: draft.title.trim(),
      venue_name: draft.venueName.trim(),
      lat: draft.location!.latitude,
      lng: draft.location!.longitude,
      place_id: draft.location!.placeId ?? null,
      starts_at: draft.startsAt!.toISOString(),
      quantity: draft.quantity,
      price_cents: cents,
      at_or_below_cost: cents > 0 && draft.atOrBelowCost,
      note: draft.note.trim(),
    },
  });
}

export async function requestTickets(
  listingId: string,
  count: number,
  note: string,
): Promise<string> {
  assertLive("ask for tickets");
  return rpc<string>("request_tickets", {
    p_listing: listingId,
    p_count: count,
    p_note: note.trim() || null,
  });
}

export async function decideTicketRequest(
  requestId: string,
  approve: boolean,
): Promise<void> {
  assertLive(approve ? "approve requests" : "decline requests");
  await rpc("decide_ticket_request", {
    p_request: requestId,
    p_approve: approve,
  });
}

export async function cancelTicketRequest(requestId: string): Promise<void> {
  assertLive("cancel requests");
  await rpc("cancel_ticket_request", { p_request: requestId });
}

export async function withdrawTicketListing(listingId: string): Promise<void> {
  assertLive("take down tickets");
  await rpc("withdraw_ticket_listing", { p_listing: listingId });
}

/** Chat between the owner and an approved requester. */
export async function openTicketChat(requestId: string): Promise<string> {
  assertLive("message people");
  return rpc<string>("open_ticket_chat", { p_request: requestId });
}
