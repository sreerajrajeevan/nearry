import test from "node:test";
import assert from "node:assert/strict";
import { createPrefetch } from "../src/utils/prefetch";

test("a load started on touch is the one the screen gets", async () => {
  let runs = 0;
  const p = createPrefetch<number>(10_000);
  p.warm("plan:1", async () => ++runs);
  p.warm("plan:1", async () => ++runs);
  assert.equal(await p.take("plan:1", async () => ++runs), 1);
  assert.equal(runs, 1);
});

test("it is used once; the next refresh loads again", async () => {
  let runs = 0;
  const p = createPrefetch<number>(10_000);
  p.warm("plan:1", async () => ++runs);
  await p.take("plan:1", async () => ++runs);
  assert.equal(await p.take("plan:1", async () => ++runs), 2);
});

test("a stale warm load is ignored", async () => {
  let clock = 0,
    runs = 0;
  const p = createPrefetch<number>(10_000, () => clock);
  p.warm("plan:1", async () => ++runs);
  clock = 10_001;
  assert.equal(await p.take("plan:1", async () => ++runs), 2);
});

test("other plans and accounts are not mixed up", async () => {
  const p = createPrefetch<string>(10_000);
  p.warm("plan:1:me", async () => "one for me");
  assert.equal(await p.take("plan:2:me", async () => "two"), "two");
  assert.equal(
    await p.take("plan:1:you", async () => "one for you"),
    "one for you",
  );
  assert.equal(await p.take("plan:1:me", async () => "x"), "one for me");
});

test("a failed warm load fails only the screen that takes it", async () => {
  const p = createPrefetch<string>(10_000);
  p.warm("plan:1", async () => {
    throw new Error("offline");
  });
  await assert.rejects(
    p.take("plan:1", async () => "fresh"),
    /offline/,
  );
  assert.equal(await p.take("plan:1", async () => "fresh"), "fresh");
});
