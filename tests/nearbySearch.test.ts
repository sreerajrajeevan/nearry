import test from "node:test";
import assert from "node:assert/strict";
import { searchNearby } from "../src/utils/nearbySearch";

type P = { id: string; distanceKm?: number };
const steps = [2, 5, 10, 25, 50];

function world(plans: P[], pageSize = 30) {
  const calls: string[] = [];
  const sorted = [...plans].sort(
    (a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity),
  );
  return {
    calls,
    within: async (km: number) => {
      calls.push(`within ${km}`);
      const items = sorted.filter((p) => (p.distanceKm ?? Infinity) <= km);
      return {
        items: items.slice(0, pageSize),
        cursor: items.length > pageSize ? "more" : null,
      };
    },
    anywhere: async () => {
      calls.push("anywhere");
      return {
        items: sorted.slice(0, pageSize),
        cursor: sorted.length > pageSize ? "more" : null,
      };
    },
  };
}

test("one trip when something is within the chosen distance", async () => {
  const w = world([{ id: "a", distanceKm: 3 }]);
  const r = await searchNearby({
    baseKm: 5,
    maxKm: 50,
    steps,
    nearestFirst: false,
    ...w,
  });
  assert.deepEqual(
    r.page.items.map((p) => p.id),
    ["a"],
  );
  assert.equal(r.km, 5);
  assert.equal(r.farther, false);
  assert.deepEqual(w.calls, ["within 5"]);
});

test("widens straight to the step that reaches the nearest plan", async () => {
  const w = world([
    { id: "b", distanceKm: 40 },
    { id: "a", distanceKm: 18 },
    { id: "far", distanceKm: 163 },
  ]);
  const r = await searchNearby({
    baseKm: 5,
    maxKm: 50,
    steps,
    nearestFirst: false,
    ...w,
  });
  assert.equal(r.km, 25);
  assert.deepEqual(
    r.page.items.map((p) => p.id),
    ["a"],
  );
  assert.deepEqual(w.calls, ["within 5", "anywhere", "within 25"]);
});

test("sorted nearest first, the anywhere page is reused", async () => {
  const w = world([
    { id: "a", distanceKm: 18 },
    { id: "b", distanceKm: 40 },
  ]);
  const r = await searchNearby({
    baseKm: 5,
    maxKm: 50,
    steps,
    nearestFirst: true,
    ...w,
  });
  assert.equal(r.km, 25);
  assert.deepEqual(
    r.page.items.map((p) => p.id),
    ["a"],
  );
  assert.equal(r.page.cursor, null);
  assert.deepEqual(w.calls, ["within 5", "anywhere"]);
});

test("a full nearest page inside the distance keeps its cursor", async () => {
  const w = world(
    Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, distanceKm: 12 + i })),
    3,
  );
  const r = await searchNearby({
    baseKm: 2,
    maxKm: 50,
    steps,
    nearestFirst: true,
    ...w,
  });
  assert.equal(r.km, 25);
  assert.equal(r.page.items.length, 3);
  assert.equal(r.page.cursor, "more");
});

test("nothing within the maximum: the nearest plans anywhere", async () => {
  const w = world([{ id: "kozhikode", distanceKm: 163 }]);
  const r = await searchNearby({
    baseKm: 10,
    maxKm: 50,
    steps,
    nearestFirst: false,
    ...w,
  });
  assert.equal(r.farther, true);
  assert.equal(r.km, 50);
  assert.deepEqual(
    r.page.items.map((p) => p.id),
    ["kozhikode"],
  );
  assert.deepEqual(w.calls, ["within 10", "anywhere"]);
});

test("no plans anywhere: empty after two trips", async () => {
  const w = world([]);
  const r = await searchNearby({
    baseKm: 10,
    maxKm: 50,
    steps,
    nearestFirst: false,
    ...w,
  });
  assert.deepEqual(r.page.items, []);
  assert.equal(r.farther, false);
  assert.equal(r.km, 50);
  assert.deepEqual(w.calls, ["within 10", "anywhere"]);
});

test("already at the maximum distance: straight to anywhere", async () => {
  const w = world([{ id: "x", distanceKm: 70 }]);
  const r = await searchNearby({
    baseKm: 50,
    maxKm: 50,
    steps,
    nearestFirst: false,
    ...w,
  });
  assert.equal(r.farther, true);
  assert.deepEqual(w.calls, ["within 50", "anywhere"]);
});

test("a plan without a known distance never breaks the search", async () => {
  const w = {
    calls: [] as string[],
    within: async () => ({ items: [] as P[], cursor: null }),
    anywhere: async () => ({ items: [{ id: "x" }] as P[], cursor: null }),
  };
  const r = await searchNearby({
    baseKm: 5,
    maxKm: 50,
    steps,
    nearestFirst: false,
    ...w,
  });
  assert.equal(r.farther, true);
});
