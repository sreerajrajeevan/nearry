import { test } from "node:test";
import assert from "node:assert/strict";
import {
  connectionIsSlow,
  createSignInFetch,
} from "../src/services/signInTransport";

const base = "https://backend.invalid";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a connection is slow when the typical recent request is slow", () => {
  assert.equal(connectionIsSlow([]), false);
  assert.equal(connectionIsSlow([9000, 9000]), false); // too few to tell
  assert.equal(connectionIsSlow([300, 400, 9000]), false); // one slow request
  assert.equal(connectionIsSlow([3000, 4000, 200]), true);
  assert.equal(connectionIsSlow([3000, 4000, 5000, 100, 200]), true);
});

/** Every answer takes `ms`; a request aborted early counts as a resend. */
const slowServer = (ms: number) => {
  let calls = 0;
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    calls++;
    return new Promise<Response>((resolve, reject) => {
      const t = setTimeout(() => resolve(new Response("[]")), ms);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(t);
        reject(new Error("aborted"));
      });
    });
  }) as typeof fetch;
  return { fetcher, calls: () => calls };
};

test("on a slow connection, slow reads finish instead of being cut off and resent", async () => {
  // Answers take 60 ms; "slow" is above 30 ms; a read quiet for 40 ms would
  // normally be resent, and the deadline is 200 ms.
  const server = slowServer(60);
  const request = createSignInFetch(base, server.fetcher, 200, 40, 30);
  // The first reads teach it the connection is slow (they are resent once).
  for (let i = 0; i < 3; i++) await request(`${base}/rest/v1/profiles?i=${i}`);
  const before = server.calls();
  const response = await request(`${base}/rest/v1/profiles?after`);
  assert.equal(response.status, 200);
  assert.equal(server.calls() - before, 1, "no resend once known slow");
});

test("on a slow connection requests get twice the time", async () => {
  // Deadline 100 ms, answers take 150 ms: fails until it knows it is slow.
  const server = slowServer(150);
  const request = createSignInFetch(base, server.fetcher, 100, 0, 30);
  const failures = [];
  for (let i = 0; i < 3; i++)
    failures.push(
      await request(`${base}/rest/v1/bookings?i=${i}`).then(
        () => "ok",
        () => "timeout",
      ),
    );
  assert.deepEqual(failures, ["timeout", "timeout", "timeout"]);
  const response = await request(`${base}/rest/v1/bookings?after`);
  assert.equal(response.status, 200);
});

test("a fast connection keeps the normal deadline", async () => {
  const server = slowServer(5);
  const request = createSignInFetch(base, server.fetcher, 100, 0, 30);
  for (let i = 0; i < 4; i++) await request(`${base}/rest/v1/venues?i=${i}`);
  const stuck = createSignInFetch(base, slowServer(10_000).fetcher, 80, 0, 30);
  const started = Date.now();
  await assert.rejects(stuck(`${base}/rest/v1/venues`), /took too long/);
  assert.ok(Date.now() - started < 400);
  await wait(1);
});
