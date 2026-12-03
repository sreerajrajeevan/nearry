import type { NeedPost } from "../services/mappers";
import { postState } from "./flowState";

/** Grouping, dates and status words for the host's own posts. */

export type MyPostsFilter = "all" | "upcoming" | "past" | "cancelled";
export type MyPostTone = "live" | "full" | "closed" | "ended" | "cancelled";
export type MyPostSection = {
  key: string;
  title: string;
  kind: "upcoming" | "past" | "cancelled";
  data: NeedPost[];
};

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Weekday, day and month for the date tile: "SUN", "6", "DEC". */
export function dateTile(iso: string) {
  const d = new Date(iso);
  return {
    weekday: WEEKDAYS[d.getDay()],
    day: String(d.getDate()),
    month: MONTHS[d.getMonth()].slice(0, 3).toUpperCase(),
  };
}

const dayNumber = (d: Date) =>
  Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "Today", "Tomorrow", "In 5 days", "3 weeks ago", by calendar day. */
export function relativeDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = dayNumber(d) - dayNumber(now);
  if (days === 0)
    return d.getTime() > now.getTime() ? "Today" : "Earlier today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  const n = Math.abs(days);
  const span =
    n < 14
      ? plural(n, "day")
      : n < 60
        ? plural(Math.round(n / 7), "week")
        : plural(Math.round(n / 30), "month");
  return days > 0 ? `In ${span}` : `${span} ago`;
}

/** One plain word or two for where the plan stands. */
export function myPostStatus(
  post: NeedPost,
  now = Date.now(),
): { label: string; tone: MyPostTone } {
  if (post.status === "cancelled")
    return { label: "Cancelled", tone: "cancelled" };
  if (new Date(post.startsAt).getTime() <= now)
    return { label: "Ended", tone: "ended" };
  const state = postState(post, now);
  if (state.label === "Full") return { label: "Full", tone: "full" };
  if (!state.accepting) return { label: "Requests closed", tone: "closed" };
  return { label: "Open", tone: "live" };
}

function phase(post: NeedPost, now: number) {
  if (post.status === "cancelled") return "cancelled" as const;
  return new Date(post.startsAt).getTime() > now
    ? ("upcoming" as const)
    : ("past" as const);
}

const startTime = (post: NeedPost) => new Date(post.startsAt).getTime();

/**
 * Coming up (soonest first), then past plans by month (newest first), then
 * cancelled. Months in the current year drop the year: "November".
 */
export function groupMyPosts(
  posts: NeedPost[],
  filter: MyPostsFilter,
  now = new Date(),
): MyPostSection[] {
  const t = now.getTime();
  const show = (kind: MyPostSection["kind"]) =>
    filter === "all" || filter === kind;
  const upcoming = posts
    .filter((p) => phase(p, t) === "upcoming")
    .sort((a, b) => startTime(a) - startTime(b));
  const past = posts
    .filter((p) => phase(p, t) === "past")
    .sort((a, b) => startTime(b) - startTime(a));
  const cancelled = posts
    .filter((p) => phase(p, t) === "cancelled")
    .sort((a, b) => startTime(b) - startTime(a));

  const sections: MyPostSection[] = [];
  if (show("upcoming") && upcoming.length)
    sections.push({
      key: "upcoming",
      title: "Coming up",
      kind: "upcoming",
      data: upcoming,
    });
  if (show("past")) {
    for (const p of past) {
      const d = new Date(p.startsAt);
      const key = `past-${d.getFullYear()}-${d.getMonth()}`;
      const last = sections[sections.length - 1];
      if (last?.key === key) last.data.push(p);
      else
        sections.push({
          key,
          title:
            d.getFullYear() === now.getFullYear()
              ? MONTHS[d.getMonth()]
              : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
          kind: "past",
          data: [p],
        });
    }
  }
  if (show("cancelled") && cancelled.length)
    sections.push({
      key: "cancelled",
      title: "Cancelled",
      kind: "cancelled",
      data: cancelled,
    });
  return sections;
}
