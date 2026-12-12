# Spare Tickets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people post spare movie/event tickets, approve requests, and chat to hand them over.

**Architecture:** New tables `ticket_listings` and `ticket_requests` with security-definer RPCs; conversations gain a `ticket_id` context; a client service with a demo/mock path; four screens/sections wired into Home, the post tab, Activity and notifications.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo/React Native, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-13-spare-tickets-design.md`

## Global Constraints
- Migration file `supabase/migrations/00073_spare_tickets.sql` (00072 is taken by the App Store branch); run `npm run sql:generate`.
- Kinds: `movie`, `event`. Quantity 1–10. Price per ticket 0–100000 rupees in paise (`price_cents`), >0 requires `at_or_below_cost = true`.
- Listing visible while `status='open'` and `starts_at > now()`; `starts_at` within 60 days.
- Notification kinds: `ticket_request`, `ticket_approved`, `ticket_declined`; `ref_id` = listing id.
- Report kind `ticket`; admin "remove" deletes the listing.
- Personal, onboarded, active accounts only; blocks respected both ways.
- Copy: "Pay only after you receive the ticket." appears on details and in the ticket chat banner.

## Review Focus
1. Approving more than remain → refused; two approvals racing → never over-allocate (row lock).
2. Listing whose show has started → not listed, cannot be requested or approved.
3. Blocked pair → cannot request; listing hidden from the blocked side.
4. Withdrawn listing → pending requests declined with a notice.
5. Ticket chat opens only between owner and an approved requester.

---

### Task 1: Database
**Files:** Create `supabase/migrations/00073_spare_tickets.sql`; modify `supabase/run-all.sql` (generated), `scripts/reset-test-data.mjs` if it lists tables; test `tests/database.test.ts`.

**Produces RPCs:** `create_ticket_listing(p jsonb) → uuid`, `list_nearby_tickets(p_lat float8, p_lng float8, p_radius_km float8 default 25) → jsonb`, `get_ticket_listing(p_id uuid) → jsonb` (includes my request; owner also gets requests), `list_my_ticket_activity() → jsonb` ({listings, requests}), `request_tickets(p_listing uuid, p_count int, p_note text default null) → uuid`, `decide_ticket_request(p_request uuid, p_approve boolean) → void`, `cancel_ticket_request(p_request uuid) → void`, `withdraw_ticket_listing(p_listing uuid) → void`, `open_ticket_chat(p_request uuid) → uuid` (conversation id). `list_my_conversations` / `conversation_safety` include ticket context (`kind:'ticket'`, `ticket_id`). `submit_content_report('ticket',…)` and `review_content_report` remove.

- [ ] Test "spare tickets: post, request, approve until gone, chat, withdraw" and "spare tickets: blocked, own, started and over-asking requests are refused".
- [ ] Implement migration; `npm run sql:generate`; tests pass.

### Task 2: Client service
**Files:** Create `src/services/tickets.ts`, `src/utils/tickets.ts`; modify `src/data/mock.ts`, `src/services/chat.ts` mapping; test `tests/tickets.test.ts`.
**Produces:** types `TicketListing`, `TicketRequest`; `validateTicketDraft(d) → string|null`; `ticketPriceLabel(cents) → string`; service functions mirroring the RPCs.
- [ ] Unit tests for validation and labels; implement; pass.

### Task 3: Screens
**Files:** Create `src/screens/personal/CreateTicketScreen.tsx`, `TicketDetailsScreen.tsx`, `AllTicketsScreen.tsx`, `src/components/SpareTickets.tsx`; modify navigation types/stack, `NearbyScreen.tsx`, `CreatePostScreen.tsx`/`PostEditor.tsx` entry card, `ActivityScreen.tsx`, `notificationTarget.ts`, `ConversationScreen.tsx` context.
- [ ] typecheck; web demo screenshots of each screen.

### Task 4: Verify and PR
- [ ] `npm test`, typecheck, prettier, sql:check; push `feat/spare-tickets`; open PR.
