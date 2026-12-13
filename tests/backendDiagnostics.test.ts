import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSignInFetch,
  noteAppState,
} from "../src/services/signInTransport";
import {
  configureDiagnostics,
  reportBackendFailure,
} from "../src/services/diagnostics";

const base = "https://backend.invalid";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("polled and feed read RPCs recover from one gateway error", async () => {
  for (const rpc of [
    "unread_counts",
    "discover_posts",
    "discover_offers",
    "plans_for_day",
    "host_request_page",
  ]) {
    let calls = 0;
    const request = createSignInFetch(
      base,
      (async () =>
        new Response("{}", {
          status: ++calls === 1 ? 504 : 200,
        })) as typeof fetch,
    );
    const result = await request(`${base}/rest/v1/rpc/${rpc}`, {
      method: "POST",
      body: "{}",
    });
    assert.equal(result.status, 200, rpc);
    assert.equal(calls, 2, rpc);
  }
});

test("time spent in the background does not count toward the deadline", async () => {
  const reports: string[] = [];
  configureDiagnostics((e) => reports.push(e.message));
  try {
    let release!: () => void;
    const request = createSignInFetch(
      base,
      (async () => {
        await new Promise<void>((resolve) => (release = resolve));
        return new Response('{"ok":true}');
      }) as typeof fetch,
      40,
    );
    const pending = request(`${base}/rest/v1/posts`);
    noteAppState("background");
    await wait(100); // well past the 40ms deadline while away
    noteAppState("active");
    await wait(10); // a timer that fires on resume must not fail the request
    release();
    assert.deepEqual(await (await pending).json(), { ok: true });
    assert.deepEqual(reports, []);

    // Back in the foreground, a stalled request still times out and reports.
    const stalled = createSignInFetch(
      base,
      (() => new Promise<Response>(() => {})) as typeof fetch,
      30,
    );
    await assert.rejects(
      stalled(`${base}/rest/v1/posts`),
      /connection took too long/,
    );
    assert.deepEqual(reports, ["Backend timeout"]);
  } finally {
    noteAppState("active");
    configureDiagnostics(() => {});
  }
});

test("a screen load failing on an error already reported is not reported twice", () => {
  const reports: string[] = [];
  configureDiagnostics((e) => reports.push(e.message));
  try {
    reportBackendFailure("server");
    reportBackendFailure("query");
    assert.deepEqual(reports, ["Backend server"]);
  } finally {
    configureDiagnostics(() => {});
  }
});
