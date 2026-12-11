import { test } from "node:test";
import assert from "node:assert/strict";
import { ChatOutbox, unconfirmedMessages } from "../src/utils/chatOutbox";

test("messages appear before the network completes and each send has its own state", async () => {
  const box = new ChatOutbox(() => {});
  box.add("one", " Hello ");
  let release!: () => void;
  const first = box.send(
    "one",
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  assert.equal(box.snapshot()[0].body, "Hello");
  assert.equal(box.snapshot()[0].delivery, "sending");
  box.add("two", "Next message");
  await box.send("two", async () => {});
  assert.deepEqual(
    box.snapshot().map((m) => m.id),
    ["one"],
  );
  release();
  await first;
  assert.deepEqual(box.snapshot(), []);
});

test("failure retains the bubble; retry keeps the exact id and body and blocks double retry", async () => {
  const box = new ChatOutbox(() => {});
  box.add("same-id", "hello");
  await box.send("same-id", async () => {
    throw new Error("timeout");
  });
  assert.equal(box.snapshot()[0].delivery, "failed");
  let calls = 0,
    release!: () => void;
  const retry = box.send("same-id", async (body, key) => {
    calls++;
    assert.equal(key, "same-id");
    assert.equal(body, "hello");
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  await box.send("same-id", async () => {
    calls++;
  });
  assert.equal(calls, 1);
  release();
  await retry;
  assert.equal(box.snapshot().length, 0);
});

test("blank, oversized and duplicate enqueues are rejected", () => {
  const box = new ChatOutbox(() => {});
  assert.equal(box.add("a", "  "), false);
  assert.equal(box.add("a", "x".repeat(2001)), false);
  assert.equal(box.add("a", "hello"), true);
  assert.equal(box.add("a", "hello"), false);
});

test("realtime confirmations hide pending copies without hiding identical distinct messages", () => {
  const box = new ChatOutbox(() => {});
  box.add("a", "hi");
  box.add("b", "hi");
  assert.deepEqual(
    unconfirmedMessages(box.snapshot(), [
      { id: "server", mine: true, clientKey: "a" },
    ]).map((m) => m.id),
    ["b"],
  );
  assert.equal(
    unconfirmedMessages(box.snapshot(), [
      { id: "server", mine: false, clientKey: "a" },
    ]).length,
    2,
  );
});

test("an old room finishing cannot remove pending sends from a new room", async () => {
  const old = new ChatOutbox(() => {}),
    next = new ChatOutbox(() => {});
  old.add("id", "old");
  next.add("id", "new");
  await old.send("id", async () => {});
  assert.equal(next.snapshot()[0].body, "new");
});
