import { test } from "node:test";
import assert from "node:assert/strict";
import { ADS_OFF, adAfter, adsFor, parseAdSettings } from "../src/utils/ads";

const unit = "ca-app-pub-3940256099942544/2247696110";
const on = {
  enabled: true,
  unitId: unit,
  nearby: true,
  offers: true,
  everyN: 7,
};

test("ad settings fail closed", () => {
  assert.deepEqual(parseAdSettings(on), on);
  assert.deepEqual(parseAdSettings(null), ADS_OFF);
  assert.deepEqual(parseAdSettings("on"), ADS_OFF);
  assert.deepEqual(parseAdSettings({ ...on, enabled: "true" }), ADS_OFF);
  assert.deepEqual(parseAdSettings({ ...on, unitId: "" }), ADS_OFF);
  assert.deepEqual(parseAdSettings({ ...on, unitId: "my-unit" }), ADS_OFF);
  assert.equal(parseAdSettings({ ...on, everyN: 1 }).everyN, 7);
  assert.equal(parseAdSettings({ ...on, everyN: 6 }).everyN, 6);
  assert.equal(parseAdSettings({ ...on, offers: undefined }).offers, false);
});

test("business accounts never see ads", () => {
  assert.deepEqual(adsFor(on, "business"), ADS_OFF);
  assert.deepEqual(adsFor(on, "personal"), on);
  assert.deepEqual(adsFor(on, null), on);
});

test("one ad after every Nth card, only where switched on", () => {
  const slots = Array.from({ length: 22 }, (_, i) => i).filter((i) =>
    adAfter(on, "nearby", i),
  );
  assert.deepEqual(slots, [6, 13, 20]);
  assert.equal(adAfter({ ...on, offers: false }, "offers", 6), false);
  assert.equal(adAfter(ADS_OFF, "nearby", 6), false);
  assert.equal(adAfter(on, "nearby", -1), false);
});

test("a short, complete list still shows one ad after its last card", () => {
  const slots = (total?: number) =>
    Array.from({ length: total ?? 5 }, (_, i) => i).filter((i) =>
      adAfter(on, "nearby", i, total),
    );
  assert.deepEqual(slots(5), [4]);
  assert.deepEqual(slots(3), [2]);
  // Too short: no ad.
  assert.deepEqual(slots(2), []);
  // More may load (total unknown): wait for the Nth card.
  assert.deepEqual(slots(undefined), []);
  // Long enough: only the regular slots.
  assert.deepEqual(slots(on.everyN), [on.everyN - 1]);
  assert.deepEqual(slots(9), [6]);
  assert.equal(adAfter(ADS_OFF, "nearby", 4, 5), false);
});
