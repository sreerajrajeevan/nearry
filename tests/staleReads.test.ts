import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSignInFetch,
  noteAppState,
} from "../src/services/signInTransport";

const base = "https://backend.invalid";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** First call never answers (a frozen connection); later calls answer. */
const frozenOnce = () => {
  let calls = 0;
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    calls++;
    if (calls === 1)
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        ),
      );
    return new Response('{"ok":true}');
  }) as typeof fetch;
  return { fetcher, calls: () => calls };
};

test("a read stuck on a dead connection is sent again, well before the deadline", async () => {
  const f = frozenOnce();
  const request = createSignInFetch(base, f.fetcher, 2_000, 40);
  const started = Date.now();
  const response = await request(`${base}/rest/v1/join_requests?select=*`);
  assert.equal(await response.text(), '{"ok":true}');
  assert.equal(f.calls(), 2);
  assert.ok(Date.now() - started < 1_000);
});

test("a read RPC is retried the same way", async () => {
  const f = frozenOnce();
  const request = createSignInFetch(base, f.fetcher, 2_000, 40);
  const response = await request(`${base}/rest/v1/rpc/plans_for_day`, {
    method: "POST",
    body: "{}",
  });
  assert.equal(response.status, 200);
  assert.equal(f.calls(), 2);
});

test("writes are never sent twice", async () => {
  const f = frozenOnce();
  const request = createSignInFetch(base, f.fetcher, 150, 40);
  await assert.rejects(
    request(`${base}/rest/v1/rpc/request_to_join`, {
      method: "POST",
      body: "{}",
    }),
    /took too long/,
  );
  assert.equal(f.calls(), 1);
});

test("a read still stuck after one fresh try fails at the deadline, not forever", async () => {
  const fetcher = (async (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener("abort", () =>
        reject(new Error("aborted")),
      ),
    )) as typeof fetch;
  let calls = 0;
  const counted = (async (...a: Parameters<typeof fetch>) => {
    calls++;
    return fetcher(...a);
  }) as typeof fetch;
  const request = createSignInFetch(base, counted, 200, 40);
  await assert.rejects(
    request(`${base}/rest/v1/bookings?select=*`),
    /took too long/,
  );
  assert.equal(calls, 2);
});

test("coming back to the app resends a read that was left hanging", async () => {
  const f = frozenOnce();
  // Stale timer far away: only the resume should trigger the resend.
  const request = createSignInFetch(base, f.fetcher, 60_000, 30_000);
  const pending = request(`${base}/rest/v1/post_cards?select=*`);
  await wait(10);
  noteAppState("background");
  await wait(10);
  const started = Date.now();
  noteAppState("active");
  const response = await pending;
  assert.equal(response.status, 200);
  assert.equal(f.calls(), 2);
  const waited = Date.now() - started;
  assert.ok(waited >= 2_000 && waited < 4_000, `resent after ${waited} ms`);
});

test("a read the database cancelled for running too long is tried once more", async () => {
  let calls = 0;
  const request = createSignInFetch(base, (async () =>
    ++calls === 1
      ? new Response(
          '{"code":"57014","message":"canceling statement due to statement timeout"}',
          { status: 500 },
        )
      : new Response("[]")) as typeof fetch);
  const response = await request(`${base}/rest/v1/rpc/discover_posts`, {
    method: "POST",
    body: "{}",
  });
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
});

test("other server errors on reads keep their body and are not retried", async () => {
  let calls = 0;
  const request = createSignInFetch(base, (async () => {
    calls++;
    return new Response(
      '{"code":"P0001","message":"Choose valid discovery filters"}',
      { status: 500 },
    );
  }) as typeof fetch);
  const response = await request(`${base}/rest/v1/rpc/discover_posts`, {
    method: "POST",
    body: "{}",
  });
  assert.equal(response.status, 500);
  assert.match(await response.text(), /Choose valid discovery filters/);
  assert.equal(calls, 1);
});
