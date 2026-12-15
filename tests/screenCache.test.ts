import test from "node:test";
import assert from "node:assert/strict";
import {
  clearScreenCache,
  readScreenCache,
  screenCacheGeneration,
  writeScreenCache,
} from "../src/utils/screenCache";

test("keeps what a screen last showed", () => {
  clearScreenCache();
  writeScreenCache("post:1", { title: "Coffee" });
  assert.deepEqual(readScreenCache("post:1"), { title: "Coffee" });
  assert.equal(readScreenCache("post:2"), undefined);
});

test("signing out empties it, and late answers cannot refill it", () => {
  clearScreenCache();
  const started = screenCacheGeneration();
  writeScreenCache("my-blocks", ["a"]);
  clearScreenCache();
  assert.equal(readScreenCache("my-blocks"), undefined);
  writeScreenCache("my-blocks", ["late"], started);
  assert.equal(readScreenCache("my-blocks"), undefined);
});

test("drops the least recently used past its limit", () => {
  clearScreenCache();
  for (let i = 0; i < 130; i++) writeScreenCache(`k${i}`, i);
  assert.equal(readScreenCache("k0"), undefined);
  assert.equal(readScreenCache("k129"), 129);
  writeScreenCache("k10", 10);
  for (let i = 130; i < 240; i++) writeScreenCache(`k${i}`, i);
  assert.equal(readScreenCache("k10"), 10);
});
