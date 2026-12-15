/**
 * Finds the plans for Home in at most three round trips:
 * 1. within the chosen distance;
 * 2. if that is empty, the nearest plans anywhere (nearest first);
 * 3. only when the feed is sorted some other way, the plans within the
 *    smallest distance step that reaches the nearest plan.
 * It used to try every distance step in turn (up to six trips in a row).
 */
export type SearchPage<T> = { items: T[]; cursor: unknown };

export async function searchNearby<T extends { distanceKm?: number }>(opts: {
  /** The distance asked for. */
  baseKm: number;
  /** The furthest Home looks before falling back to "anywhere". */
  maxKm: number;
  /** The distance steps Home offers, smallest first. */
  steps: readonly number[];
  /** True when the feed is sorted nearest first. */
  nearestFirst: boolean;
  within: (km: number) => Promise<SearchPage<T>>;
  /** Plans anywhere, nearest first, with the same filters. */
  anywhere: () => Promise<SearchPage<T>>;
}): Promise<{ page: SearchPage<T>; km: number; farther: boolean }> {
  const first = await opts.within(opts.baseKm);
  if (first.items.length)
    return { page: first, km: opts.baseKm, farther: false };
  return fallBack(first);

  async function fallBack(empty: SearchPage<T>) {
    const any = await opts.anywhere();
    const nearest = any.items[0]?.distanceKm;
    if (!any.items.length)
      return { page: empty, km: opts.maxKm, farther: false };
    if (nearest == null || !Number.isFinite(nearest) || nearest > opts.maxKm)
      return { page: any, km: opts.maxKm, farther: true };
    const km =
      opts.steps.find(
        (s) => s >= nearest && s > opts.baseKm && s <= opts.maxKm,
      ) ?? opts.maxKm;
    if (!opts.nearestFirst)
      return { page: await opts.within(km), km, farther: false };
    // Nearest first: the "anywhere" page already holds the closest plans.
    const inside = any.items.filter((p) => (p.distanceKm ?? Infinity) <= km);
    return {
      page: {
        items: inside,
        // Everything after a plan beyond the distance is further still.
        cursor: inside.length === any.items.length ? any.cursor : null,
      },
      km,
      farther: false,
    };
  }
}

/** True when two positions are within about 100 m of each other. */
export function closeTo(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
  metres = 100,
): boolean {
  const dLat = (a.latitude - b.latitude) * 111_320;
  const dLng =
    (a.longitude - b.longitude) *
    111_320 *
    Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot(dLat, dLng) <= metres;
}
