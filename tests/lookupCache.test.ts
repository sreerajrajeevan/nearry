import test from "node:test";
import assert from "node:assert/strict";
import { createLookupCache } from "../src/utils/lookupCache";

const fetcher = (data: Record<string, string>) => {
  const asked: string[][] = [];
  return {
    asked,
    fetch: async (ids: string[]) => {
      asked.push(ids);
      return new Map(ids.filter((id) => data[id]).map((id) => [id, data[id]]));
    },
  };
};

test("a refresh asks only for ids it has not seen", async () => {
  const cache = createLookupCache<string>(60_000);
  const f = fetcher({ a: "A.jpg", b: "B.jpg" });
  const first = await cache.getMany(["a", "b", "c"], f.fetch);
  assert.deepEqual(
    [...first],
    [
      ["a", "A.jpg"],
      ["b", "B.jpg"],
    ],
  );
  const again = await cache.getMany(["a", "b", "c", "d"], f.fetch);
  assert.deepEqual(f.asked, [["a", "b", "c"], ["d"]]);
  assert.equal(again.get("a"), "A.jpg");
  assert.equal(again.has("c"), false);
});

test("everything known: no request at all", async () => {
  const cache = createLookupCache<string>(60_000);
  const f = fetcher({ a: "A.jpg" });
  await cache.getMany(["a"], f.fetch);
  await cache.getMany(["a", "a"], f.fetch);
  assert.equal(f.asked.length, 1);
});

test("stale entries and forgotten ids are asked for again", async () => {
  let clock = 0;
  const cache = createLookupCache<string>(1_000, () => clock);
  const f = fetcher({ a: "A.jpg", b: "B.jpg" });
  await cache.getMany(["a", "b"], f.fetch);
  clock = 1_001;
  await cache.getMany(["a"], f.fetch);
  cache.forget("b");
  await cache.getMany(["b"], f.fetch);
  cache.forget();
  await cache.getMany(["a"], f.fetch);
  assert.deepEqual(f.asked, [["a", "b"], ["a"], ["b"], ["a"]]);
});

test("a failed lookup is not remembered", async () => {
  const cache = createLookupCache<string>(60_000);
  await assert.rejects(
    cache.getMany(["a"], async () => {
      throw new Error("offline");
    }),
  );
  const f = fetcher({ a: "A.jpg" });
  assert.equal((await cache.getMany(["a"], f.fetch)).get("a"), "A.jpg");
});
