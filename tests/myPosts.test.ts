import { test } from "node:test";
import assert from "node:assert/strict";
import type { NeedPost } from "../src/services/mappers";
import {
  dateTile,
  groupMyPosts,
  myPostStatus,
  relativeDay,
} from "../src/utils/myPosts";

// Local times, so the tests read the same in any timezone.
const now = new Date(2026, 11, 3, 16, 0); // Thu 3 Dec 2026, 4 pm
const at = (y: number, m: number, d: number, h = 19) =>
  new Date(y, m, d, h).toISOString();

function post(id: string, startsAt: string, extra: Partial<NeedPost> = {}) {
  return {
    id,
    authorId: "me",
    authorName: "Me",
    title: id,
    description: "",
    startsAt,
    vacancies: 4,
    joinedCount: 1,
    spotsLeft: 3,
    tags: [],
    status: "open",
    createdAt: at(2026, 10, 1),
    ...extra,
  } as NeedPost;
}

test("date tile shows weekday, day and month", () => {
  assert.deepEqual(dateTile(at(2026, 11, 6)), {
    weekday: "SUN",
    day: "6",
    month: "DEC",
  });
});

test("relative day reads naturally both ways", () => {
  assert.equal(relativeDay(at(2026, 11, 3, 19), now), "Today");
  assert.equal(relativeDay(at(2026, 11, 4), now), "Tomorrow");
  assert.equal(relativeDay(at(2026, 11, 8), now), "In 5 days");
  assert.equal(relativeDay(at(2026, 11, 24), now), "In 3 weeks");
  assert.equal(relativeDay(at(2027, 2, 10), now), "In 3 months");
  assert.equal(relativeDay(at(2026, 11, 3, 9), now), "Earlier today");
  assert.equal(relativeDay(at(2026, 11, 2), now), "Yesterday");
  assert.equal(relativeDay(at(2026, 10, 29), now), "4 days ago");
  assert.equal(relativeDay(at(2026, 10, 10), now), "3 weeks ago");
  assert.equal(relativeDay(at(2026, 7, 1), now), "4 months ago");
});

test("status says plainly whether a plan is live, full, ended or cancelled", () => {
  const n = now.getTime();
  assert.deepEqual(myPostStatus(post("a", at(2026, 11, 6)), n), {
    label: "Open",
    tone: "live",
  });
  assert.equal(
    myPostStatus(post("b", at(2026, 11, 6), { spotsLeft: 0 }), n).label,
    "Full",
  );
  assert.equal(
    myPostStatus(post("c", at(2026, 11, 6), { status: "closed" }), n).label,
    "Requests closed",
  );
  assert.deepEqual(myPostStatus(post("d", at(2026, 10, 1)), n), {
    label: "Ended",
    tone: "ended",
  });
  assert.deepEqual(
    myPostStatus(post("e", at(2026, 11, 6), { status: "cancelled" }), n),
    { label: "Cancelled", tone: "cancelled" },
  );
});

test("all posts: coming up soonest first, past by month newest first, then cancelled", () => {
  const posts = [
    post("past-nov-a", at(2026, 10, 2)),
    post("soon-2", at(2026, 11, 20)),
    post("cancelled", at(2026, 11, 9), { status: "cancelled" }),
    post("past-oct", at(2026, 9, 15)),
    post("soon-1", at(2026, 11, 6)),
    post("past-nov-b", at(2026, 10, 28)),
    post("past-2025", at(2025, 11, 25)),
  ];
  const sections = groupMyPosts(posts, "all", now);
  assert.deepEqual(
    sections.map((s) => [s.title, s.data.map((p) => p.id)]),
    [
      ["Coming up", ["soon-1", "soon-2"]],
      ["November", ["past-nov-b", "past-nov-a"]],
      ["October", ["past-oct"]],
      ["December 2025", ["past-2025"]],
      ["Cancelled", ["cancelled"]],
    ],
  );
  assert.equal(sections[0].kind, "upcoming");
  assert.equal(sections[1].kind, "past");
});

test("filters keep only their own sections", () => {
  const posts = [
    post("soon", at(2026, 11, 6)),
    post("old", at(2026, 10, 2)),
    post("gone", at(2026, 11, 9), { status: "cancelled" }),
  ];
  const ids = (f: Parameters<typeof groupMyPosts>[1]) =>
    groupMyPosts(posts, f, now).flatMap((s) => s.data.map((p) => p.id));
  assert.deepEqual(ids("upcoming"), ["soon"]);
  assert.deepEqual(ids("past"), ["old"]);
  assert.deepEqual(ids("cancelled"), ["gone"]);
  assert.deepEqual(groupMyPosts([], "all", now), []);
});
