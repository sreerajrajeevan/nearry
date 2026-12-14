import test from "node:test";
import assert from "node:assert/strict";
import { reviewPromptDue } from "../src/utils/reviewPrompt";

const now = new Date("2026-12-14T12:00:00Z");
const old = "2026-12-01T00:00:00Z";

test("asks only after a good moment on an account a few days old", () => {
  assert.equal(
    reviewPromptDue({
      accountCreatedAt: old,
      lastAskedAt: null,
      hadGoodMoment: true,
      now,
    }),
    true,
  );
  assert.equal(
    reviewPromptDue({
      accountCreatedAt: old,
      lastAskedAt: null,
      hadGoodMoment: false,
      now,
    }),
    false,
  );
  assert.equal(
    reviewPromptDue({
      accountCreatedAt: "2026-12-12T12:00:00Z",
      lastAskedAt: null,
      hadGoodMoment: true,
      now,
    }),
    false,
  );
  assert.equal(
    reviewPromptDue({
      accountCreatedAt: "oops",
      lastAskedAt: null,
      hadGoodMoment: true,
      now,
    }),
    false,
  );
});

test("asks at most once every 90 days", () => {
  assert.equal(
    reviewPromptDue({
      accountCreatedAt: old,
      lastAskedAt: "2026-11-01T00:00:00Z",
      hadGoodMoment: true,
      now,
    }),
    false,
  );
  assert.equal(
    reviewPromptDue({
      accountCreatedAt: "2026-01-01T00:00:00Z",
      lastAskedAt: "2026-09-01T00:00:00Z",
      hadGoodMoment: true,
      now,
    }),
    true,
  );
});
