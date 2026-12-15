import test from "node:test";
import assert from "node:assert/strict";
import { createChunkedAuthStorage } from "../src/services/chunkedAuthStorage";

// Counts every encrypted-store call: each is a slow Keystore round trip on
// Android, and every backend request used to read the whole session again.
const counted = () => {
  const values = new Map<string, string>();
  const calls = { get: 0, set: 0, remove: 0 };
  let failSet = false;
  return {
    values,
    calls,
    fail: (on: boolean) => {
      failSet = on;
    },
    getItem: async (k: string) => {
      calls.get++;
      return values.get(k) ?? null;
    },
    setItem: async (k: string, v: string) => {
      calls.set++;
      if (failSet) throw new Error("keystore busy");
      values.set(k, v);
    },
    removeItem: async (k: string) => {
      calls.remove++;
      values.delete(k);
    },
  };
};
const fixture = () => {
  const secure = counted(),
    legacy = counted();
  let n = 0;
  return {
    secure,
    legacy,
    store: createChunkedAuthStorage(secure, legacy, () => `generation-${++n}`),
  };
};
const session = JSON.stringify({ access_token: "jwt", pad: "x".repeat(3000) });

test("reading the session again does not touch the encrypted store", async () => {
  const { secure, store } = fixture();
  await store.setItem("s", session);
  const before = secure.calls.get;
  for (let i = 0; i < 20; i++) assert.equal(await store.getItem("s"), session);
  assert.equal(secure.calls.get, before);
});

test("a cold read hits the store once, then serves from memory", async () => {
  const { secure, legacy } = fixture();
  const writer = createChunkedAuthStorage(secure, legacy, () => "generation-a");
  await writer.setItem("s", session);
  const fresh = createChunkedAuthStorage(secure, legacy, () => "generation-b");
  const before = secure.calls.get;
  const reads = await Promise.all(
    Array.from({ length: 10 }, () => fresh.getItem("s")),
  );
  assert.ok(reads.every((r) => r === session));
  const coldCost = secure.calls.get - before;
  assert.ok(coldCost > 0);
  await fresh.getItem("s");
  assert.equal(secure.calls.get - before, coldCost);
});

test("a new session is seen at once and survives a restart", async () => {
  const { secure, legacy, store } = fixture();
  await store.setItem("s", "old");
  await store.setItem("s", "new");
  assert.equal(await store.getItem("s"), "new");
  const fresh = createChunkedAuthStorage(secure, legacy, () => "generation-z");
  assert.equal(await fresh.getItem("s"), "new");
});

test("signing out is seen at once and survives a restart", async () => {
  const { secure, legacy, store } = fixture();
  await store.setItem("s", session);
  await store.removeItem("s");
  assert.equal(await store.getItem("s"), null);
  const fresh = createChunkedAuthStorage(secure, legacy, () => "generation-z");
  assert.equal(await fresh.getItem("s"), null);
});

test("a failed save does not leave memory claiming it was saved", async () => {
  const { secure, store } = fixture();
  await store.setItem("s", "committed");
  secure.fail(true);
  await assert.rejects(store.setItem("s", "lost"));
  secure.fail(false);
  assert.equal(await store.getItem("s"), "committed");
});

test("a slow read started before a save cannot overwrite the newer value", async () => {
  const { secure, legacy } = fixture();
  const writer = createChunkedAuthStorage(secure, legacy, () => "generation-a");
  await writer.setItem("s", "old");
  const store = createChunkedAuthStorage(secure, legacy, () => "generation-b");
  const reading = store.getItem("s");
  const saving = store.setItem("s", "new");
  await Promise.all([reading, saving]);
  assert.equal(await store.getItem("s"), "new");
});
