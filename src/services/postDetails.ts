import { getPost } from "./posts";
import { listRequestsForPost, myRequestForPost } from "./joinRequests";
import { isPersonalSelfieChecked } from "./selfieVerification";
import { getVenue } from "./venues";
import { publicAvatars } from "./profile";
import type { NeedPost } from "./mappers";
import { createPrefetch } from "../utils/prefetch";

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
  const [p, reqs, mine, selfieChecked, venue, avatars] = await Promise.all([
    first ? Promise.resolve(first) : getPost(postId),
    listRequestsForPost(postId),
    myId ? myRequestForPost(postId, myId) : Promise.resolve(null),
    isPersonalSelfieChecked(authorId).catch(() => false),
    venueId ? getVenue(venueId).catch(() => null) : Promise.resolve(null),
    publicAvatars([authorId]).catch(() => new Map<string, string>()),
  ]);
  if (!p) throw new Error("Post not found.");
  return {
    post: p,
    requests: reqs,
    myRequest: mine,
    selfieChecked,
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
