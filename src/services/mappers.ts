import type { PlanDetails } from "../utils/planComposer";
import { mediaFromRow, type ChatMedia } from "../utils/chatMedia";
import {
  PostLocation,
  validPostLocation,
  postLocationPatch,
} from "../utils/postLocation";
import { AccountType } from "../navigation/types";
import {
  onboardingPreferences,
  type OnboardingPreferences,
} from "../utils/onboarding";

/**
 * Explicit mappings between Postgres rows (snake_case) and application
 * models (camelCase). Every service must convert through these — never
 * `as`-cast a raw row onto an app type.
 */

// ── Profiles ──────────────────────────────────────────────

export type DbProfile = {
  onboarding_preferences?: unknown;
  suspended_at?: string | null;
  deletion_requested_at?: string | null;
  terms_version?: string | null;
  id: string;
  account_type: AccountType;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  interests: string[] | null;
  gender?: "male" | "female" | "other" | null;
  age?: number | null;
  business_name: string | null;
  business_details: Record<string, unknown> | null;
  verification_status: "unverified" | "pending" | "verified" | "rejected";
  onboarding_completed: boolean;
  role_selected?: boolean;
  created_at: string;
};

export type Profile = {
  onboardingPreferences?: OnboardingPreferences;
  suspendedAt?: string;
  deletionRequestedAt?: string;
  termsVersion?: string;
  id: string;
  accountType: AccountType;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  interests: string[];
  gender?: "male" | "female" | "other";
  age?: number;
  businessName?: string;
  businessDetails: Record<string, unknown>;
  verificationStatus: DbProfile["verification_status"];
  onboardingCompleted: boolean;
  roleSelected?: boolean;
  createdAt: string;
};

export function toProfile(row: DbProfile): Profile {
  return {
    onboardingPreferences: onboardingPreferences(row.onboarding_preferences),
    suspendedAt: row.suspended_at ?? undefined,
    deletionRequestedAt: row.deletion_requested_at ?? undefined,
    termsVersion: row.terms_version ?? undefined,
    id: row.id,
    accountType: row.account_type,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? undefined,
    bio: row.bio ?? undefined,
    interests: row.interests ?? [],
    gender: row.gender ?? undefined,
    age: row.age ?? undefined,
    businessName: row.business_name ?? undefined,
    businessDetails: row.business_details ?? {},
    verificationStatus: row.verification_status,
    onboardingCompleted: row.onboarding_completed,
    roleSelected: row.role_selected ?? row.onboarding_completed,
    createdAt: row.created_at,
  };
}

// ── Venues ────────────────────────────────────────────────

export type DbVenue = {
  id: string;
  business_id: string | null;
  name: string;
  category: string;
  area: string;
  location: unknown;
  rating: number | null;
  open_now: boolean | null;
  amenities: string[];
  created_at: string;
};

export type Venue = {
  id: string;
  businessId?: string;
  name: string;
  category: string;
  area: string;
  rating: number;
  openNow: boolean;
  amenities: string[];
  createdAt: string;
  /** Populated by nearby search / mock data only. */
  distanceKm?: number;
  /** Populated from live offers (milestone 5). */
  liveOffer?: string;
};

export function toVenue(row: DbVenue): Venue {
  return {
    id: row.id,
    businessId: row.business_id ?? undefined,
    name: row.name,
    category: row.category,
    area: row.area,
    rating: Number(row.rating ?? 0),
    openNow: row.open_now ?? true,
    amenities: row.amenities ?? [],
    createdAt: row.created_at,
  };
}

// ── Posts ─────────────────────────────────────────────────

export type DbPost = {
  plan_details?: PlanDetails;
  id: string;
  author_id: string;
  title: string;
  description: string;
  venue_id: string | null;
  venue_name: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  location_source?: PostLocation["source"] | null;
  location_place_id?: string | null;
  location_cached_at?: string | null;
  distance_km?: number;
  starts_at: string;
  expires_at: string | null;
  vacancies: number;
  cost_cents: number | null;
  tags: string[] | null;
  gender_preference?: "male" | "female" | "any" | null;
  status: "open" | "closed" | "cancelled";
  created_at: string;
  // Joined aggregates (optional, present when selected):
  author?: { display_name: string } | null;
  urgent?: boolean | null;
  auto_accept?: boolean | null;
  approved_count?: number;
};

export type NeedPost = {
  planDetails?: PlanDetails;
  /** Explicit demo fixture only; database mappers never provide sample photography. */
  demoScene?: "coffee" | "court" | "walk";
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  coverPhotoUrl?: string;
  title: string;
  description: string;
  venueId?: string;
  venueName?: string;
  location?: PostLocation;
  locationCachedAt?: string;
  distanceKm?: number;
  startsAt: string;
  expiresAt?: string;
  vacancies: number;
  /** Approved participants so far. */
  joinedCount: number;
  /** vacancies - joinedCount, floored at 0. */
  spotsLeft: number;
  costCents?: number;
  tags: string[];
  /** Optional host preference for who joins. */
  genderPreference?: "male" | "female" | "any";
  status: "open" | "closed" | "cancelled";
  createdAt: string;
  /** "Players needed now": nearby people were alerted when it was posted. */
  urgent?: boolean;
  /** Requests are accepted automatically until the plan is full. */
  autoAccept?: boolean;
};

export function toNeedPost(row: DbPost): NeedPost {
  const joinedCount = row.approved_count ?? 0;
  return {
    planDetails: row.plan_details ?? {},
    id: row.id,
    authorId: row.author_id,
    authorName: row.author?.display_name ?? "Someone",
    title: row.title,
    description: row.description,
    venueId: row.venue_id ?? undefined,
    venueName: row.venue_name ?? undefined,
    location:
      validPostLocation({
        latitude: row.location_lat,
        longitude: row.location_lng,
        source: row.location_source,
        placeId: row.location_place_id ?? undefined,
      }) &&
      (row.location_source !== "google" ||
        (!!row.location_cached_at &&
          Date.now() - Date.parse(row.location_cached_at) < 29 * 86400000))
        ? {
            latitude: row.location_lat!,
            longitude: row.location_lng!,
            source: row.location_source!,
            placeId: row.location_place_id ?? undefined,
          }
        : undefined,
    locationCachedAt: row.location_cached_at ?? undefined,
    distanceKm: row.distance_km,
    startsAt: row.starts_at,
    expiresAt: row.expires_at ?? undefined,
    vacancies: row.vacancies,
    joinedCount,
    spotsLeft: Math.max(0, row.vacancies - joinedCount),
    costCents: row.cost_cents ?? undefined,
    tags: row.tags ?? [],
    genderPreference: row.gender_preference ?? undefined,
    ...(row.urgent ? { urgent: true } : {}),
    ...(row.auto_accept ? { autoAccept: true } : {}),
    status: row.status,
    createdAt: row.created_at,
  };
}

export type NewPostInput = {
  planDetails?: PlanDetails;
  title: string;
  description: string;
  venueId?: string;
  venueName?: string;
  location?: PostLocation;
  startsAt: string;
  expiresAt?: string;
  vacancies: number;
  costCents?: number;
  tags: string[];
  genderPreference?: "male" | "female" | "any";
  urgent?: boolean;
  autoAccept?: boolean;
};

export function toDbNewPost(
  authorId: string,
  input: NewPostInput,
): Record<string, unknown> {
  return {
    plan_details: input.planDetails ?? {},
    author_id: authorId,
    title: input.title,
    description: input.description,
    venue_id: input.venueId ?? null,
    venue_name: input.venueName ?? null,
    ...postLocationPatch(input.location ?? null),
    starts_at: input.startsAt,
    expires_at: input.expiresAt ?? null,
    vacancies: input.vacancies,
    cost_cents: input.costCents ?? null,
    tags: input.tags,
    gender_preference: input.genderPreference ?? null,
    status: "open",
    // Only sent when on, so servers without these columns still accept plans.
    ...(input.urgent ? { urgent: true } : {}),
    ...(input.autoAccept ? { auto_accept: true } : {}),
  };
}

// ── Join requests ─────────────────────────────────────────

export type DbJoinRequest = {
  id: string;
  post_id: string;
  requester_id: string;
  status: "pending" | "approved" | "declined" | "withdrawn" | "full";
  decline_count: number;
  created_at: string;
  note?: string | null;
  requester?: { display_name: string; avatar_url?: string | null } | null;
};

export type JoinRequest = {
  id: string;
  postId: string;
  requesterId: string;
  requesterName: string;
  /** Public profile photo, when the requester has one. */
  requesterAvatar?: string;
  status: "pending" | "approved" | "declined" | "withdrawn" | "full";
  /** Times the host declined this user for this post. At 2, no more requests. */
  declineCount: number;
  createdAt: string;
  /** Optional note from the requester, seen only by them and the host. */
  note?: string;
};

export function toJoinRequest(row: DbJoinRequest): JoinRequest {
  return {
    id: row.id,
    postId: row.post_id,
    requesterId: row.requester_id,
    requesterName: row.requester?.display_name ?? "Someone",
    ...(row.requester?.avatar_url
      ? { requesterAvatar: row.requester.avatar_url }
      : {}),
    status: row.status,
    declineCount: row.decline_count ?? 0,
    createdAt: row.created_at,
    ...(row.note ? { note: row.note } : {}),
  };
}

// ── Offers ────────────────────────────────────────────────

export type DbOffer = {
  walk_in?: boolean;
  price_per_year?: boolean;
  id: string;
  business_id: string;
  title: string;
  description: string;
  discount_pct: number | null;
  price_cents: number | null;
  starts_at: string;
  ends_at: string;
  venue_id: string | null;
  slot_capacity: number;
  slot_minutes?: number;
  resource_key?: string;
  max_redemptions: number | null;
  redemptions: number;
  status: "draft" | "live" | "ended" | "cancelled";
  cover_photo_url: string | null;
  is_spotlight: boolean;
  auto_confirm?: boolean | null;
  created_at: string;
  business?: { display_name: string } | null;
};

export type Offer = {
  walkIn?: boolean;
  pricePerYear?: boolean;
  distanceKm?: number;
  activeBookings?: number;
  id: string;
  businessId: string;
  businessName: string;
  title: string;
  description: string;
  discountPct?: number;
  priceCents?: number;
  startsAt: string;
  endsAt: string;
  venueId?: string;
  slotCapacity: number;
  slotMinutes?: number;
  resourceKey?: string;
  maxRedemptions?: number;
  redemptions: number;
  status: "draft" | "live" | "ended" | "cancelled";
  coverPhotoUrl?: string;
  isSpotlight: boolean;
  /** Bookings are confirmed as soon as they are made. */
  autoConfirm?: boolean;
  createdAt: string;
};

export function toOffer(row: DbOffer): Offer {
  return {
    distanceKm: Number.isFinite((row as any).distance_km)
      ? (row as any).distance_km
      : undefined,
    id: row.id,
    businessId: row.business_id,
    businessName: row.business?.display_name ?? "Business",
    title: row.title,
    description: row.description,
    discountPct: row.discount_pct ?? undefined,
    priceCents: row.price_cents ?? undefined,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    venueId: row.venue_id ?? undefined,
    walkIn: row.walk_in ?? false,
    pricePerYear: row.price_per_year ?? false,
    slotCapacity: row.slot_capacity,
    slotMinutes: row.slot_minutes ?? 60,
    resourceKey: row.resource_key ?? "default",
    maxRedemptions: row.max_redemptions ?? undefined,
    redemptions: row.redemptions,
    status: row.status,
    coverPhotoUrl: row.cover_photo_url ?? undefined,
    isSpotlight: row.is_spotlight ?? false,
    autoConfirm: row.auto_confirm ?? false,
    createdAt: row.created_at,
  };
}

// ── Bookings ──────────────────────────────────────────────

export type DbBooking = {
  id: string;
  offer_id: string;
  customer_id: string;
  business_id?: string;
  slot: string;
  party_size: number;
  hold_expires_at?: string | null;
  pass_code?: string | null;
  checked_in_at?: string | null;
  status: "pending" | "confirmed" | "cancelled";
  created_at: string;
  customer?: { display_name: string } | null;
  offer?: {
    title?: string;
    business?: { display_name?: string; business_name?: string | null } | null;
  } | null;
  customer_name?: string;
  offer_title?: string;
};

export type Booking = {
  id: string;
  offerId: string;
  customerId: string;
  businessId?: string;
  businessName?: string;
  customerName: string;
  offerTitle: string;
  slot: string;
  partySize: number;
  status: "pending" | "confirmed" | "cancelled";
  createdAt: string;
  holdExpiresAt?: string;
  /** Shown at the venue once the booking is confirmed. */
  passCode?: string;
  checkedInAt?: string;
};

export function toBooking(row: DbBooking): Booking {
  return {
    id: row.id,
    offerId: row.offer_id,
    customerId: row.customer_id,
    businessId: (row as Record<string, unknown>).business_id as
      string | undefined,
    businessName:
      row.offer?.business?.business_name?.trim() ||
      row.offer?.business?.display_name,
    customerName: row.customer?.display_name ?? row.customer_name ?? "Someone",
    offerTitle: row.offer?.title ?? row.offer_title ?? "Offer",
    slot: row.slot,
    partySize: row.party_size,
    holdExpiresAt: row.hold_expires_at ?? undefined,
    status: row.status,
    createdAt: row.created_at,
    passCode: row.pass_code ?? undefined,
    checkedInAt: row.checked_in_at ?? undefined,
  };
}

/** True when a pending booking's 30-minute confirmation hold has lapsed. */
export function isHoldExpired(b: Booking, now = new Date()): boolean {
  return (
    b.status === "pending" &&
    !!b.holdExpiresAt &&
    new Date(b.holdExpiresAt).getTime() <= now.getTime()
  );
}

/**
 * True when a booking can no longer be confirmed: hold lapsed or slot passed.
 * Mirrors the server-side change_booking_status guard.
 */
export function isBookingStale(b: Booking, now = new Date()): boolean {
  if (b.status !== "pending") return false;
  return isHoldExpired(b, now) || new Date(b.slot).getTime() <= now.getTime();
}

// ── Chat ──────────────────────────────────────────────────

export type Conversation = {
  id: string;
  otherUserId: string;
  otherName: string;
  /** The other side is a business account; show its business name. */
  otherIsBusiness?: boolean;
  otherBusinessName?: string;
  postId?: string;
  bookingId?: string;
  /** Spare-tickets chat between the owner and an approved requester. */
  ticketId?: string;
  contextTitle: string;
  lastBody?: string;
  lastAt?: string;
  unreadCount: number;
};

export function toConversation(row: Record<string, unknown>): Conversation {
  return {
    id: row.id as string,
    otherUserId: row.other_user_id as string,
    otherName: (row.other_name as string) ?? "Someone",
    otherIsBusiness: row.other_is_business === true,
    otherBusinessName: (row.other_business_name as string) || undefined,
    postId: (row.post_id as string) ?? undefined,
    bookingId: (row.booking_id as string) ?? undefined,
    ticketId: (row.ticket_id as string) ?? undefined,
    contextTitle: (row.context_title as string) ?? "Chat",
    lastBody: (row.last_body as string) ?? undefined,
    lastAt: (row.last_at as string) ?? undefined,
    unreadCount: Number(row.unread_count ?? 0),
  };
}

export type DbMessage = {
  client_key?: string | null;
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  sender?: { display_name: string } | null;
  media_kind?: string | null;
  media_path?: string | null;
  media_duration_ms?: number | null;
};

export type ChatMessage = {
  clientKey?: string;
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
  mine: boolean;
  /** Voice note, or a photo in a spare-tickets chat. */
  media?: ChatMedia;
};

export function toChatMessage(row: DbMessage, myId: string): ChatMessage {
  return {
    id: row.id,
    clientKey: row.client_key ?? undefined,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    senderName: row.sender?.display_name ?? "Someone",
    body: row.body,
    createdAt: row.created_at,
    mine: row.sender_id === myId,
    media: mediaFromRow(row),
  };
}

// ── Notifications ─────────────────────────────────────────

export type DbNotification = {
  thread_key?: string | null;
  unread_count?: number;
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  ref_id: string | null;
  read_at: string | null;
  created_at: string;
};

export type AppNotification = {
  threadKey?: string;
  unreadCount?: number;
  id: string;
  kind: string;
  title: string;
  body: string;
  refId?: string;
  read: boolean;
  createdAt: string;
};

export function toAppNotification(row: DbNotification): AppNotification {
  return {
    threadKey: row.thread_key ?? undefined,
    unreadCount: row.unread_count,
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    refId: row.ref_id ?? undefined,
    read:
      row.unread_count == null ? row.read_at !== null : row.unread_count === 0,
    createdAt: row.created_at,
  };
}
