import { test } from "node:test";
import assert from "node:assert/strict";
import { createSignInFetch } from "../src/services/signInTransport";
import { configureDiagnostics } from "../src/services/diagnostics";

const base = "https://backend.invalid";

test("transient gateways recover once for profile/activity reads and preserve RPC input", async () => {
  for (const rpc of ["get_my_profile", "activity_requests"]) {
    let calls = 0;
    const body = JSON.stringify({ p_history: false });
    const request = createSignInFetch(base, (async (_url, init) => {
      assert.equal(init?.method, "POST");
      assert.equal(init.body, body);
      return ++calls === 1
        ? new Response("gateway timeout", { status: 504 })
        : new Response('{"items":[]}', { headers: { "x-test": "ok" } });
    }) as typeof fetch);
    const result = await request(`${base}/rest/v1/rpc/${rpc}`, {
      method: "POST",
      body,
    });
    assert.equal(calls, 2);
    assert.deepEqual(await result.json(), { items: [] });
    assert.equal(result.headers.get("x-test"), "ok");
  }
});

test("a failed retry is returned and reported; recovered gateways do not send a failure alert", async () => {
  const reports: string[] = [];
  configureDiagnostics((e) => reports.push(e.message));
  try {
    let calls = 0;
    const recovered = createSignInFetch(
      base,
      (async () =>
        new Response("{}", {
          status: ++calls === 1 ? 503 : 200,
        })) as typeof fetch,
    );
    assert.equal((await recovered(`${base}/rest/v1/posts`)).status, 200);
    assert.deepEqual(reports, []);
    calls = 0;
    const failed = createSignInFetch(base, (async () => {
      calls++;
      return new Response("still unavailable", { status: 502 });
    }) as typeof fetch);
    const result = await failed(`${base}/rest/v1/posts`);
    assert.equal(calls, 2);
    assert.equal(result.status, 502);
    assert.equal(await result.text(), "still unavailable");
    assert.deepEqual(reports, ["Backend server"]);
  } finally {
    configureDiagnostics(() => {});
  }
});

test("writes, auth requests, unknown RPCs and authorization/rate-limit failures are never replayed", async () => {
  for (const [path, method, status] of [
    ["/rest/v1/rpc/request_to_join", "POST", 504],
    ["/rest/v1/rpc/select_account_type", "POST", 503],
    ["/rest/v1/rpc/unknown_read", "POST", 502],
    ["/rest/v1/posts", "POST", 504],
    ["/rest/v1/posts", "PATCH", 504],
    ["/rest/v1/posts", "DELETE", 504],
    ["/auth/v1/otp", "POST", 504],
    ["/storage/v1/object/photos/a.jpg", "POST", 504],
    ["/rest/v1/posts", "GET", 401],
    ["/rest/v1/posts", "GET", 403],
    ["/rest/v1/posts", "GET", 429],
    ["/rest/v1/posts", "GET", 500],
  ] as const) {
    let calls = 0;
    const request = createSignInFetch(base, (async () => {
      calls++;
      return new Response("failed", { status });
    }) as typeof fetch);
    assert.equal((await request(base + path, { method })).status, status);
    assert.equal(calls, 1, path + " " + method);
  }
});

test("single-use Request bodies are cloned for both attempts", async () => {
  let calls = 0;
  const request = createSignInFetch(base, (async (input) => {
    assert.equal(await (input as Request).text(), "{}");
    return new Response("{}", { status: ++calls === 1 ? 504 : 200 });
  }) as typeof fetch);
  const input = new Request(`${base}/rest/v1/rpc/get_my_profile`, {
    method: "POST",
    body: "{}",
  });
  assert.equal((await request(input)).status, 200);
  assert.equal(calls, 2);
  assert.equal(input.bodyUsed, false);
});

test("the retry backoff obeys the original deadline and caller cancellation", async () => {
  for (const cancel of [false, true]) {
    let calls = 0;
    const controller = new AbortController();
    const request = createSignInFetch(
      base,
      (async () => {
        calls++;
        return new Response("gateway", { status: 504 });
      }) as typeof fetch,
      cancel ? 1000 : 20,
    );
    const pending = request(`${base}/rest/v1/rpc/get_my_profile`, {
      method: "POST",
      signal: controller.signal,
    });
    if (cancel) setTimeout(() => controller.abort(), 10);
    await assert.rejects(
      pending,
      cancel ? /cancelled/ : /connection took too long/,
    );
    await new Promise((resolve) => setTimeout(resolve, 270));
    assert.equal(calls, 1, "no late retry after cancellation/deadline");
  }
});

test("an already cancelled read is not sent", async () => {
  let calls = 0;
  const request = createSignInFetch(base, (async () => {
    calls++;
    return new Response("{}");
  }) as typeof fetch);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    request(`${base}/rest/v1/posts`, { signal: controller.signal }),
    /cancelled/,
  );
  assert.equal(calls, 0);
});
