import { getSupabase, isDemoMode } from "./supabase";
import { getPost } from "./posts";
import { listRequestsForPost, myRequestForPost } from "./joinRequests";
import { isPersonalProfileVerified } from "./profileVerification";
import { getVenue } from "./venues";
import { publicAvatars } from "./profile";
import type { NeedPost } from "./mappers";
import { createPrefetch } from "../utils/prefetch";

async function loadAttendees(postId: string) {
  if (isDemoMode()) return [];
  const { data, error } = await getSupabase()!.rpc("list_plan_attendees", {
    p_post_id: postId,
  });
  if (error) throw error;
  const rows = (data ?? []) as Array<{
    user_id: string;
    display_name: string;
    profile_verified?: boolean;
  }>;
  const avatars = await publicAvatars(rows.map((row) => row.user_id)).catch(
    () => new Map<string, string>(),
  );
  return rows.map((row) => ({
    id: row.user_id,
    name: row.display_name,
    verified: row.profile_verified === true,
    avatar: avatars.get(row.user_id),
  }));
}

async function fetchDetails(
  postId: string,
  myId: string | undefined,
  card: NeedPost | null,
) {
  // From a card we already know the host and venue, so everything loads in
  // one round instead of the plan first and the rest after it.
  const first = card ? null : await getPost(postId);
  if (!card && !first) throw new Error("Post not found.");
  const authorId = (card ?? first)!.authorId;
  const venueId = (card ?? first)!.venueId;
  const [p, reqs, mine, profileVerified, venue, avatars, attendees] =
    await Promise.all([
      first ? Promise.resolve(first) : getPost(postId),
      listRequestsForPost(postId),
      myId ? myRequestForPost(postId, myId) : Promise.resolve(null),
      isPersonalProfileVerified(authorId).catch(() => false),
      venueId ? getVenue(venueId).catch(() => null) : Promise.resolve(null),
      publicAvatars([authorId]).catch(() => new Map<string, string>()),
      myId && myId !== authorId
        ? loadAttendees(postId).catch(() => null)
        : null,
    ]);
  if (!p) throw new Error("Post not found.");
  return {
    post: p,
    requests: reqs,
    attendees,
    myRequest: mine,
    profileVerified,
    venue,
    authorAvatar: avatars.get(p.authorId),
  };
}

export type PostDetails = Awaited<ReturnType<typeof fetchDetails>>;

const prefetch = createPrefetch<PostDetails>(10_000);
const keyOf = (postId: string, myId?: string) => `${postId}:${myId ?? ""}`;

/** Start loading a plan's page as soon as its card is touched. */
export function warmPostDetails(card: NeedPost, myId?: string) {
  prefetch.warm(keyOf(card.id, myId), () => fetchDetails(card.id, myId, card));
}

/** A plan's page: the load started on touch if there is one, else a new one. */
export function loadPostDetails(postId: string, myId?: string) {
  return prefetch.take(keyOf(postId, myId), () =>
    fetchDetails(postId, myId, null),
  );
}
