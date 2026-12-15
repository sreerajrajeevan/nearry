import test from "node:test";
import assert from "node:assert/strict";
import { HOME_FEED_MAX_AGE_MS, usableHomeFeed } from "../src/utils/homeFeed";

const now = Date.UTC(2026, 11, 15, 18);
const saved = {
  version: 1,
  accountId: "me",
  scope: "kochi|10km",
  savedAt: now - 60_000,
  feed: { posts: ["coffee"] },
};

test("the same account, place and filters reopen with the saved feed", () => {
  assert.deepEqual(usableHomeFeed(saved, "me", "kochi|10km", now), {
    posts: ["coffee"],
  });
});

test("another account never sees it", () => {
  assert.equal(usableHomeFeed(saved, "someone-else", "kochi|10km", now), null);
  assert.equal(usableHomeFeed(saved, null, "kochi|10km", now), null);
});

test("another place or filter waits for a fresh load", () => {
  assert.equal(usableHomeFeed(saved, "me", "kochi|25km", now), null);
});

test("an old or damaged save is ignored", () => {
  assert.equal(
    usableHomeFeed(
      { ...saved, savedAt: now - HOME_FEED_MAX_AGE_MS - 1 },
      "me",
      "kochi|10km",
      now,
    ),
    null,
  );
  assert.equal(
    usableHomeFeed({ ...saved, version: 2 }, "me", "kochi|10km", now),
    null,
  );
  assert.equal(usableHomeFeed("junk", "me", "kochi|10km", now), null);
  assert.equal(
    usableHomeFeed(
      { ...saved, savedAt: now + 3_600_000 },
      "me",
      "kochi|10km",
      now,
    ),
    null,
  );
});
