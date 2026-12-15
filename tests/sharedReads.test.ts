import { test } from "node:test";
import assert from "node:assert/strict";
import { createSignInFetch } from "../src/services/signInTransport";

const base = "https://backend.invalid";
const slow = () => {
  let calls = 0;
  const release: (() => void)[] = [];
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    calls++;
    await new Promise<void>((r) => release.push(r));
    return new Response(
      JSON.stringify({ n: calls, body: init?.body ?? null }),
      {
        headers: { "content-type": "application/json" },
      },
    );
  }) as typeof fetch;
  return {
    fetcher,
    calls: () => calls,
    releaseAll: () => release.splice(0).forEach((r) => r()),
  };
};
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

test("identical reads at the same moment share one request", async () => {
  const s = slow();
  const f = createSignInFetch(base, s.fetcher);
  const url = `${base}/rest/v1/join_requests?select=*`;
  const all = Promise.all([
    f(url, { headers: auth("a") }),
    f(url, { headers: auth("a") }),
    f(url, { headers: auth("a") }),
  ]);
  await new Promise((r) => setTimeout(r, 5));
  s.releaseAll();
  const responses = await all;
  assert.equal(s.calls(), 1);
  for (const r of responses)
    assert.deepEqual(await r.json(), { n: 1, body: null });
});

test("read RPCs with the same input share; different input does not", async () => {
  const s = slow();
  const f = createSignInFetch(base, s.fetcher);
  const url = `${base}/rest/v1/rpc/discover_posts`;
  const all = Promise.all([
    f(url, { method: "POST", body: '{"p_limit":30}', headers: auth("a") }),
    f(url, { method: "POST", body: '{"p_limit":30}', headers: auth("a") }),
    f(url, { method: "POST", body: '{"p_limit":8}', headers: auth("a") }),
  ]);
  await new Promise((r) => setTimeout(r, 5));
  s.releaseAll();
  await all;
  assert.equal(s.calls(), 2);
});

test("writes, other accounts, cancellable calls and later reads are never shared", async () => {
  const s = slow();
  const f = createSignInFetch(base, s.fetcher);
  const read = `${base}/rest/v1/bookings?select=*`;
  const write = `${base}/rest/v1/rpc/request_to_join`;
  const first = Promise.all([
    f(write, { method: "POST", body: "{}", headers: auth("a") }),
    f(write, { method: "POST", body: "{}", headers: auth("a") }),
    f(read, { headers: auth("a") }),
    f(read, { headers: auth("b") }),
    f(read, { headers: auth("a"), signal: new AbortController().signal }),
  ]);
  await new Promise((r) => setTimeout(r, 5));
  s.releaseAll();
  await first;
  assert.equal(s.calls(), 5);
  const later = f(read, { headers: auth("a") });
  await new Promise((r) => setTimeout(r, 5));
  s.releaseAll();
  await later;
  assert.equal(s.calls(), 6);
});

test("a failed shared read fails every caller, and the next read tries again", async () => {
  let calls = 0;
  const f = createSignInFetch(base, (async () => {
    calls++;
    if (calls === 1) throw new Error("offline");
    return new Response("[]");
  }) as typeof fetch);
  const url = `${base}/rest/v1/profiles?select=*`;
  const results = await Promise.allSettled([f(url), f(url)]);
  assert.ok(results.every((r) => r.status === "rejected"));
  assert.equal(calls, 1);
  assert.equal(await (await f(url)).text(), "[]");
});
