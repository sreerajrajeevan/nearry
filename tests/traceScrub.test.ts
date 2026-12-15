import test from "node:test";
import assert from "node:assert/strict";
import { scrubAddress, scrubTransaction } from "../src/utils/crashScrub";

const id = "7c735554-1f2e-4a5b-9c8d-0e1f2a3b4c5d";

test("addresses keep the endpoint and lose ids, filters and search text", () => {
  assert.equal(
    scrubAddress(
      `GET https://x.supabase.co/rest/v1/join_requests?requester_id=eq.${id}&select=*`,
    ),
    "GET https://x.supabase.co/rest/v1/join_requests",
  );
  assert.equal(
    scrubAddress(
      `https://x.supabase.co/storage/v1/object/avatars/${id}/12.jpg`,
    ),
    "https://x.supabase.co/storage/v1/object/avatars/:id/12.jpg",
  );
  assert.equal(
    scrubAddress("POST https://x.co/plans/42"),
    "POST https://x.co/plans/:n",
  );
});

test("a speed report keeps timings and drops people, params and bodies", () => {
  const out = scrubTransaction({
    transaction: "PostDetails",
    user: { id },
    request: { url: "x" },
    extra: { note: "hi" },
    spans: [
      {
        description: `POST https://x.supabase.co/rest/v1/rpc/discover_posts?q=coffee`,
        data: {
          url: `https://x.supabase.co/rest/v1/rpc/discover_posts?q=coffee`,
          "http.method": "POST",
          "http.response.status_code": 200,
          "http.query": "q=coffee",
          "http.request.body": '{"search":"coffee"}',
        },
      },
    ],
    contexts: {
      trace: {
        data: {
          "route.name": "PostDetails",
          "route.params": { postId: id },
          "frames.slow": 3,
          app_start_type: "cold",
        },
      },
    },
  });
  assert.equal(out.user, undefined);
  assert.equal(out.request, undefined);
  assert.equal(out.extra, undefined);
  assert.deepEqual(out.spans![0], {
    description: "POST https://x.supabase.co/rest/v1/rpc/discover_posts",
    data: {
      url: "https://x.supabase.co/rest/v1/rpc/discover_posts",
      "http.method": "POST",
      "http.response.status_code": 200,
    },
  });
  assert.deepEqual(out.contexts!.trace!.data, {
    "route.name": "PostDetails",
    "frames.slow": 3,
    app_start_type: "cold",
  });
  assert.ok(!JSON.stringify(out).includes(id));
  assert.ok(!JSON.stringify(out).includes("coffee"));
});
