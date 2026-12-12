import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyTicketDraft,
  parseTicketPrice,
  ticketAvailability,
  ticketCountLabel,
  ticketPriceCents,
  ticketPriceLabel,
  toTicketListing,
  validateTicketDraft,
  type TicketDraft,
} from "../src/utils/tickets";

const now = new Date("2026-12-13T10:00:00Z");
const ready = (patch: Partial<TicketDraft> = {}): TicketDraft => ({
  ...emptyTicketDraft(),
  kind: "movie",
  title: "Night show",
  venueName: "PVR Lulu",
  location: { latitude: 10.02, longitude: 76.3 },
  startsAt: new Date("2026-12-13T16:30:00Z"),
  ...patch,
});

test("a complete free ticket post is valid", () => {
  assert.equal(validateTicketDraft(ready(), now), null);
  assert.equal(ticketPriceCents(ready()), 0);
});

test("ticket posts need the basics, a future show and a sensible count", () => {
  assert.equal(
    validateTicketDraft(ready({ kind: null }), now),
    "Choose movie or event.",
  );
  assert.equal(
    validateTicketDraft(ready({ title: " " }), now),
    "Add the movie or event name.",
  );
  assert.equal(
    validateTicketDraft(ready({ location: null }), now),
    "Choose the theatre or venue.",
  );
  assert.equal(
    validateTicketDraft(
      ready({ startsAt: new Date("2026-12-13T10:05:00Z") }),
      now,
    ),
    "Pick a show time that hasn't started yet.",
  );
  assert.equal(
    validateTicketDraft(
      ready({ startsAt: new Date("2027-03-01T10:00:00Z") }),
      now,
    ),
    "Shows more than 60 days away can't be posted yet.",
  );
  assert.equal(
    validateTicketDraft(ready({ quantity: 11 }), now),
    "You can post 1 to 10 tickets.",
  );
});

test("paid tickets need a price and the not-more-than-I-paid tick", () => {
  assert.equal(
    validateTicketDraft(ready({ free: false, price: "" }), now),
    "Enter the price per ticket.",
  );
  assert.equal(
    validateTicketDraft(ready({ free: false, price: "180" }), now),
    "Confirm the price is not more than you paid.",
  );
  const paid = ready({ free: false, price: "₹1,80.50", atOrBelowCost: true });
  assert.equal(validateTicketDraft(paid, now), null);
  assert.equal(ticketPriceCents(paid), 18050);
  assert.equal(parseTicketPrice("abc"), null);
  assert.equal(
    validateTicketDraft(
      ready({ free: false, price: "200000", atOrBelowCost: true }),
      now,
    ),
    "Enter a price up to ₹1,00,000.",
  );
});

test("labels read naturally", () => {
  assert.equal(ticketPriceLabel(0), "Free");
  assert.equal(ticketPriceLabel(18000), "₹180 each");
  assert.equal(ticketCountLabel(1), "1 ticket");
  assert.equal(ticketCountLabel(3), "3 tickets");
  const base = {
    status: "open" as const,
    quantity: 3,
    remaining: 3,
    startsAt: "2026-12-13T16:30:00Z",
  };
  assert.equal(ticketAvailability(base, now), "3 tickets");
  assert.equal(
    ticketAvailability({ ...base, remaining: 1 }, now),
    "1 of 3 left",
  );
  assert.equal(
    ticketAvailability({ ...base, status: "given", remaining: 0 }, now),
    "All given",
  );
  assert.equal(
    ticketAvailability({ ...base, status: "withdrawn" }, now),
    "Taken down",
  );
  assert.equal(
    ticketAvailability({ ...base, startsAt: "2026-12-13T09:00:00Z" }, now),
    "Show started",
  );
});

test("server rows map to listings with the viewer's request and owner requests", () => {
  const t = toTicketListing({
    id: "t1",
    kind: "event",
    title: "Comedy night",
    venue_name: "Hall",
    lat: 10,
    lng: 76,
    starts_at: "2026-12-14T14:00:00Z",
    quantity: 2,
    remaining: 1,
    price_cents: 25000,
    note: "",
    status: "open",
    is_mine: true,
    owner: { id: "u1", name: " ", avatar_url: null },
    my_request: null,
    distance_km: 2.4,
    requests: [
      {
        id: "r1",
        requester_id: "u2",
        name: "Anu",
        count: 1,
        status: "pending",
      },
    ],
  });
  assert.equal(t.kind, "event");
  assert.equal(t.owner.name, "Someone");
  assert.equal(t.myRequest, undefined);
  assert.equal(t.distanceKm, 2.4);
  assert.equal(t.requests?.[0].name, "Anu");
});
