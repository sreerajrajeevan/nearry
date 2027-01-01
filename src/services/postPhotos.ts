import { createLookupCache } from "../utils/lookupCache";
import { assertLive } from "./demoGuard";
import { getSupabase, isDemoMode } from "./supabase";

export type PhotoRef = { id: string; photo_url: string; sort_order: number };
export const MAX_POST_PHOTOS = 5;
const demoPhotos = new Map<string, PhotoRef[]>();

export async function listPostPhotos(postId: string): Promise<PhotoRef[]> {
  if (isDemoMode()) return [...(demoPhotos.get(postId) ?? [])];
  const { data, error } = await getSupabase()!
    .from("post_photos")
    .select("id, photo_url, sort_order")
    .eq("post_id", postId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as PhotoRef[];
}

/** One batch for feed thumbnails, rather than a request for each post. */
export async function postPhotoCovers(
  postIds: string[],
): Promise<Map<string, string>> {
  const covers = new Map<string, string>();
  if (!postIds.length) return covers;
  if (isDemoMode()) {
    for (const id of postIds) {
      const first = demoPhotos.get(id)?.[0];
      if (first) covers.set(id, first.photo_url);
    }
    return covers;
  }
  return coverCache.getMany(postIds, async (ids) => {
    const found = new Map<string, string>();
    // Keep requests below URL limits when a host has a large post history.
    for (let start = 0; start < ids.length; start += 100) {
      const { data, error } = await getSupabase()!
        .from("post_photos")
        .select("post_id, photo_url, sort_order")
        .in("post_id", ids.slice(start, start + 100))
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw new Error(error.message);
      for (const row of data ?? [])
        if (!found.has(row.post_id)) found.set(row.post_id, row.photo_url);
    }
    return found;
  });
}

// Cover photos rarely change; lists refresh every minute. Any photo change
// made here clears them so the host sees their edit at once.
const coverCache = createLookupCache<string>(3 * 60_000);
export function forgetPostCovers() {
  coverCache.forget();
}

export async function addPostPhoto(
  postId: string,
  photoUrl: string,
): Promise<void> {
  assertLive("add photos");
  const existing = await listPostPhotos(postId);
  // A retry after a lost response must not attach the same uploaded photo twice.
  if (existing.some((photo) => photo.photo_url === photoUrl)) return;
  if (existing.length >= MAX_POST_PHOTOS)
    throw new Error("A post can have up to 5 photos.");
  if (isDemoMode()) {
    demoPhotos.set(postId, [
      ...existing,
      {
        id: `demo-photo-${Date.now()}-${existing.length}`,
        photo_url: photoUrl,
        sort_order: existing.length,
      },
    ]);
    return;
  }
  const sortOrder =
    Math.max(-1, ...existing.map((photo) => photo.sort_order)) + 1;
  const { error } = await getSupabase()!.from("post_photos").insert({
    post_id: postId,
    photo_url: photoUrl,
    sort_order: sortOrder,
  });
  forgetPostCovers();
  if (error) throw new Error(error.message);
}

export async function deletePostPhoto(id: string): Promise<void> {
  assertLive("delete photos");
  if (isDemoMode()) {
    for (const [postId, photos] of demoPhotos)
      demoPhotos.set(
        postId,
        photos.filter((photo) => photo.id !== id),
      );
    return;
  }
  const { error } = await getSupabase()!
    .from("post_photos")
    .delete()
    .eq("id", id);
  forgetPostCovers();
  if (error) throw new Error(error.message);
}

export type PendingPostPhoto = { uri: string; uploadedUrl?: string };

/** Preserve successful uploads and the unsaved attachments across retries. */
export async function savePostPhotos(
  postId: string,
  photos: PendingPostPhoto[],
  upload: (uri: string) => Promise<string>,
  attach: (postId: string, url: string) => Promise<void> = addPostPhoto,
): Promise<{ pending: PendingPostPhoto[]; error: string }> {
  assertLive("add photos");
  const pending: PendingPostPhoto[] = [];
  let error = "";
  // Stop at the first failure to preserve the host's chosen cover/order.
  for (let index = 0; index < photos.length; index++) {
    const photo = { ...photos[index] };
    try {
      photo.uploadedUrl ??= await upload(photo.uri);
      await attach(postId, photo.uploadedUrl);
    } catch (e) {
      pending.push(photo, ...photos.slice(index + 1));
      error = e instanceof Error ? e.message : "Please try again.";
      break;
    }
  }
  return { pending, error };
}

export type EditablePostPhoto = { uri: string; uploadedUrl?: string };
/** Upload first, then atomically replace the selection. Existing photos survive a failed upload/save. */
export async function savePhotoSelection(
  postId: string,
  photos: EditablePostPhoto[],
  upload: (uri: string) => Promise<string>,
): Promise<{ photos: EditablePostPhoto[]; error: string }> {
  assertLive("change photos");
  forgetPostCovers();
  const next = photos.map((photo) => ({ ...photo }));
  try {
    if (next.length > MAX_POST_PHOTOS)
      throw new Error("A post can have up to 5 photos.");
    for (const photo of next) photo.uploadedUrl ??= await upload(photo.uri);
    const urls = next.map((photo) => photo.uploadedUrl!);
    if (isDemoMode()) {
      const existing = demoPhotos.get(postId) ?? [];
      demoPhotos.set(
        postId,
        urls.map((url, index) => ({
          ...existing.find((photo) => photo.photo_url === url),
          id:
            existing.find((photo) => photo.photo_url === url)?.id ??
            `demo-photo-${Date.now()}-${index}`,
          photo_url: url,
          sort_order: index,
        })),
      );
    } else {
      const { error } = await getSupabase()!.rpc("set_post_photos", {
        p_post_id: postId,
        p_urls: urls,
      });
      if (error) throw new Error(error.message);
    }
    return { photos: next, error: "" };
  } catch (e) {
    return {
      photos: next,
      error:
        e instanceof Error ? e.message : "Could not save photos. Please retry.",
    };
  }
}
