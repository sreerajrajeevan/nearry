import test from "node:test";
import assert from "node:assert/strict";
import {
  isBelowMinimum,
  nudgeDue,
  parseVersionCode,
  updateStoreUrl,
} from "../src/utils/appUpdate";

test("version codes parse strictly", () => {
  assert.equal(parseVersionCode("42"), 42);
  assert.equal(parseVersionCode(7), 7);
  assert.equal(parseVersionCode(" 9 "), 9);
  assert.equal(parseVersionCode("1.2"), null);
  assert.equal(parseVersionCode(""), null);
  assert.equal(parseVersionCode(null), null);
  assert.equal(parseVersionCode(0), null);
});

test("only a known, older build is blocked", () => {
  assert.equal(isBelowMinimum(5, 7), true);
  assert.equal(isBelowMinimum(7, 7), false);
  assert.equal(isBelowMinimum(9, 7), false);
  assert.equal(isBelowMinimum(5, 0), false);
  assert.equal(isBelowMinimum(null, 7), false);
  assert.equal(isBelowMinimum(5, "oops"), false);
});

test("the store prompt shows at most every 3 days", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  assert.equal(nudgeDue(null, now), true);
  assert.equal(nudgeDue("not a date", now), true);
  assert.equal(nudgeDue("2026-12-11T10:00:00Z", now), false);
  assert.equal(nudgeDue("2026-12-10T10:00:00Z", now), true);
});

test("iPhone updates need a real Apple destination; Android keeps its Play destination", () => {
  assert.match(updateStoreUrl("android")!, /^https:\/\/play.google.com\//);
  assert.equal(updateStoreUrl("ios"), null);
  assert.equal(
    updateStoreUrl("web", "https://apps.apple.com/app/id1234567890"),
    null,
  );
  assert.equal(
    updateStoreUrl(
      "ios",
      "https://apps.apple.com/us/app/nearry/id1234567890?tracking=1#x",
    ),
    "https://apps.apple.com/us/app/nearry/id1234567890",
  );
  for (const url of [
    "https://apps.apple.com/app/idREPLACE_ME",
    "http://apps.apple.com/app/id1234567890",
    "https://apps.apple.com.evil.test/app/id1234567890",
    "https://evil.test/app/id1234567890",
    "https://user:secret@apps.apple.com/app/id1234567890",
    "https://apps.apple.com/app/id0",
    "nearry://update",
  ])
    assert.equal(updateStoreUrl("ios", url), null);
});
