# Spare tickets — design

## Intent
People book movie or event tickets and then can't go. Sree wants Nearry to let
them pass those tickets to someone nearby, free or for a price, so the seats
aren't wasted. It fits Nearry's "things happening near you, soon" idea.

## Scope (from Sree)
- Movies and ticketed events (concerts, shows, comedy, matches). Not turf or
  courts (those can be cancelled).
- Owner posts the tickets; people ask for them; the owner approves or declines.
- After approval the two chat; if it's paid, the buyer pays and the ticket is
  handed over.

## Non-goals / anti-goals
- No payments inside Nearry and no holding money (same as offers: pay directly).
- No reselling above what the owner paid (touting). The owner confirms this.
- No group chats, attendance or reminders (plans' machinery) for tickets.
- Businesses don't post spare tickets.

## Approaches considered
1. **Separate "spare tickets" listings with their own request flow (chosen).**
   Own table, request/approve, then a one-to-one chat. Reuses chat, reports,
   blocks, notifications and push.
2. Reuse plans with a "tickets only" flag — plans carry group chat, check-ins,
   "host is going" reminders and audience rules that would all need switching
   off; easy to leave something confusing on.
3. Plain noticeboard with a Message button — no approved/gone state, so owners
   keep getting messages after the tickets are gone.

## Design
**Listing:** type (Movie / Event), name, venue (place search, like plans),
date and time, number of tickets (1–10), price per ticket (Free, or ₹ amount
with a required tick "This is not more than I paid"), optional note. Shown
until the show starts; owner can withdraw it.

**Requests:** a personal account asks for 1..remaining tickets with an optional
note. One request per person per listing. Owner approves or declines each.
Approving takes tickets off the remaining count; at zero the listing is marked
"All given" and other pending requests are declined automatically. Owner and
requester can't be blocked from each other; owner can't request their own.

**Chat:** after approval, either side can open a one-to-one chat tied to the
listing (a new chat context next to plan and booking chats). The chat shows a
safety line: pay only after you receive the ticket.

**Where it shows:**
- Home: a "🎟 Spare tickets nearby" row (hidden when empty) with "See all".
- Posting: a "Have spare tickets?" card at the top of the + (post) screen.
- Activity: "Your spare tickets" and "Tickets you asked for".
- Notifications: new request (owner), approved / declined (requester).

**Safety:** Report on a listing (admins can remove it), Block, the offensive-
words filter (when that change is merged), account deletion removes listings.

## Left to the builder
Exact layout and copy within the above, file structure, demo data.
