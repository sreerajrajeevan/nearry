# Auto-confirm offers and booking passes — design (approved 2026-12-12)

**Why:** businesses want bookings accepted without tapping Confirm each time,
and a way to verify at the counter that a customer really has a confirmed
booking (and hasn't already used it).

## Auto-confirm
- Per-offer switch "Confirm bookings automatically" on Create and Edit offer,
  off by default (`offers.auto_confirm`).
- Turning it on first shows a warning: bookings are confirmed instantly, you
  can't approve or decline people one by one, everyone up to the slot limit is
  accepted. Turn on / Cancel.
- With it on, `book_offer_slot` inserts the booking as `confirmed` (no 30-min
  hold). All other limits stay: 1–4 people, one booking per offer per day,
  slot capacity, shared resources. The business can still cancel a booking in
  an emergency (Sree agreed).
- Notifications: the business gets "New booking … Confirmed automatically",
  the customer gets "Booking confirmed".

## Booking pass
- Every booking gets a random pass code (`NR-` + 6 characters from an
  unambiguous alphabet) when it becomes confirmed; existing confirmed bookings
  are backfilled. Codes are unique and not derived from the booking id.
- The customer sees "Show pass" on confirmed bookings: QR (`nearry-pass:NR-…`)
  + the code + offer, slot, party size, and "Checked in" once used.
- Business Messages tab gets a "Scan pass" button (top). It opens a camera
  scanner (expo-camera) with a type-the-code fallback. One scanner covers all
  of the business's offers.
- `check_in_booking(code, force)` (server, business-only) returns one of:
  checked_in · already (with time) · wrong_time (outside 1 h before start to
  slot end; "Check in anyway" re-calls with force) · cancelled ·
  not_confirmed · other_business · not_found. Results show customer name,
  party size, offer title and slot. Check-in sets `bookings.checked_in_at`
  once; it can't be set from the app directly.

## Non-goals
Payments, per-offer scanners, staff accounts, offline check-in.
