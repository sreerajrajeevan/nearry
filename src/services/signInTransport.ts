import { reportBackendFailure } from "./diagnostics";

// POST is also used for RPC reads. Only these audited, side-effect-free
// functions can be replayed; never infer safety from an arbitrary RPC name.
// Each one below is a plain SELECT declared `stable` in supabase/migrations.
export const READ_RPCS = new Set([
  "get_my_profile",
  "activity_requests",
  "host_request_page",
  "unread_counts",
  "discover_posts",
  "discover_offers",
  "plans_for_day",
  // Also asked for on most screens; each is a stable, read-only SELECT
  // (checked against the migrations by tests/readRpcs.test.ts).
  "unread_with_warning",
  "nearby_venues_with_distance",
  "list_nearby_tickets",
  "get_notification_preferences",
  "is_personal_selfie_checked",
  "is_personal_profile_verified",
  "list_plan_attendees",
  "list_my_conversations",
  "list_my_plan_groups",
  "list_my_ticket_activity",
  "get_plan_group",
  "notification_cards",
  "get_ad_settings",
  "get_app_release_config",
]);
const TRANSIENT_GATEWAY = new Set([502, 503, 504]);

// Android pauses JS timers while the app is in the background, so a deadline
// armed just before the user switches away fires the moment they come back,
// even though the request never had a fair chance. Only foreground time
// counts toward a deadline.
let foreground = true;
let resumes = 0;
const resumeListeners = new Set<() => void>();
/** Feed React Native AppState changes in (wired up in App.tsx). */
export function noteAppState(state: string) {
  if (state === "background") foreground = false;
  else if (state === "active") {
    const wasAway = !foreground;
    foreground = true;
    if (wasAway) {
      resumes++;
      resumeListeners.forEach((listener) => listener());
    }
  }
}
/**
 * A read that has not answered this long after the app comes back to the
 * front is on a connection the phone froze while the app was away: send it
 * again at once instead of letting the screen wait out the full deadline.
 */
const RESUME_GRACE_MS = 2_500;

/** A typical request taking longer than this means a slow connection. */
export const SLOW_REQUEST_MS = 2_500;
/**
 * Slow when the middle of the recent request times is above SLOW_REQUEST_MS
 * (needs a few samples). On a slow connection requests get twice the time
 * and slow reads are left to finish instead of being resent.
 */
export function connectionIsSlow(
  samples: readonly number[],
  slowMs = SLOW_REQUEST_MS,
): boolean {
  if (samples.length < 3) return false;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] > slowMs;
}
/** Bound backend reads/writes so a stalled connection cannot leave buttons busy forever. */
export function createSignInFetch(
  baseUrl: string,
  fetcher: typeof fetch = (...args) => fetch(...args),
  timeoutMs = 20_000,
  // A read normally answers in well under a second. One still silent after
  // this long is stuck on a dead connection: try it once more, fresh.
  staleReadMs = timeoutMs >= 15_000 ? 7_000 : 0,
  slowMs = SLOW_REQUEST_MS,
): typeof fetch {
  const origin = new URL(baseUrl).origin;
  // How long the last few requests took, to notice a slow connection.
  const recent: number[] = [];
  const sample = (ms: number) => {
    recent.push(ms);
    if (recent.length > 8) recent.shift();
  };
  const send: typeof fetch = async (input, init) => {
    const address = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    if (address.origin !== origin) return fetcher(input, init);
    const slow = connectionIsSlow(recent, slowMs);
    const baseDeadline = address.pathname.startsWith("/storage/v1/")
      ? timeoutMs * 3
      : address.pathname.endsWith("/logout")
        ? Math.min(timeoutMs, 5_000)
        : timeoutMs;
    const deadlineMs = slow ? baseDeadline * 2 : baseDeadline;
    const startedAt = Date.now(),
      resumesAtStart = resumes;
    const controller = new AbortController();
    const method = (
      init?.method ??
      (typeof Request !== "undefined" && input instanceof Request
        ? input.method
        : "GET")
    ).toUpperCase();
    const rpc = address.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/)?.[1];
    const safeRead =
      address.pathname.startsWith("/rest/v1/") &&
      (["GET", "HEAD"].includes(method) ||
        (method === "POST" && !!rpc && READ_RPCS.has(rpc)));
    // A Request body is single-use. Fetch clones so an allowed retry has the
    // exact same body without consuming the caller's original Request.
    const replayable = init?.body == null || typeof init.body === "string";
    const upstream =
      init?.signal ??
      (typeof Request !== "undefined" && input instanceof Request
        ? input.signal
        : undefined);
    const abort = () => controller.abort();
    if (upstream?.aborted) abort();
    else upstream?.addEventListener("abort", abort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      const arm = (resumesAtArm: number) =>
        setTimeout(() => {
          // Backgrounded at some point: restart the clock rather than fail.
          if (!foreground || resumes !== resumesAtArm) {
            timer = arm(resumes);
            return;
          }
          expire();
        }, deadlineMs);
      const expire = () => {
        sample(deadlineMs);
        reportBackendFailure("timeout");
        // Reject first: a fetch abort may otherwise obscure the useful timeout message.
        reject(
          new Error(
            "The connection took too long. Check your connection and try again.",
          ),
        );
        controller.abort();
      };
      timer = arm(resumes);
    });
    const request = (async () => {
      const fresh = () =>
        typeof Request !== "undefined" && input instanceof Request
          ? input.clone()
          : input;
      const sendOnce = () => {
        if (controller.signal.aborted) throw new Error("Request cancelled.");
        return fetcher(fresh(), { ...init, signal: controller.signal });
      };
      // Reads that can be replayed get their own attempt, abandoned and sent
      // again once if it goes silent (see staleReadMs and RESUME_GRACE_MS).
      const attempt = (retry: boolean): Promise<Response> => {
        // The fresh try is left to the overall deadline.
        if (!retry) return Promise.resolve().then(sendOnce);
        if (controller.signal.aborted)
          return Promise.reject(new Error("Request cancelled."));
        const own = new AbortController();
        const stop = () => own.abort();
        controller.signal.addEventListener("abort", stop, { once: true });
        let staleTimer: ReturnType<typeof setTimeout> | undefined;
        let stale = false;
        const watch = (ms: number) => {
          clearTimeout(staleTimer);
          staleTimer = setTimeout(() => {
            if (!foreground) return watch(ms);
            stale = true;
            own.abort();
          }, ms);
        };
        const resumed = () => watch(RESUME_GRACE_MS);
        watch(staleReadMs);
        resumeListeners.add(resumed);
        const settle = () => {
          clearTimeout(staleTimer);
          resumeListeners.delete(resumed);
          controller.signal.removeEventListener("abort", stop);
        };
        return fetcher(fresh(), { ...init, signal: own.signal }).then(
          (response) => {
            settle();
            return response;
          },
          (error) => {
            settle();
            if (stale && !controller.signal.aborted) return attempt(false);
            throw error;
          },
        );
      };
      // On a slow connection a quiet read is usually just slow: let it finish.
      const watched = safeRead && replayable && staleReadMs > 0 && !slow;
      const send = () => (watched ? attempt(false) : sendOnce());
      let response = await (watched ? attempt(true) : sendOnce());
      // A read the database cancelled for running too long (57014, during a
      // brief server stall) is worth one more try, like a gateway error.
      let cancelledRead = false;
      if (safeRead && replayable && response.status === 500) {
        const text = await response.text();
        cancelledRead = text.includes('"57014"');
        if (!cancelledRead)
          response = new Response(text, {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
      }
      if (
        safeRead &&
        replayable &&
        (cancelledRead || TRANSIENT_GATEWAY.has(response.status))
      ) {
        // Read and release the failed body before retrying. Both attempts and
        // this short backoff share the original deadline (not 20s each).
        if (!cancelledRead) await response.text();
        await new Promise<void>((resolve, reject) => {
          const cancelled = () => {
            clearTimeout(retryTimer);
            reject(new Error("Request cancelled."));
          };
          if (controller.signal.aborted) return cancelled();
          controller.signal.addEventListener("abort", cancelled, {
            once: true,
          });
          retryTimer = setTimeout(() => {
            controller.signal.removeEventListener("abort", cancelled);
            resolve();
          }, 250);
        });
        response = await send();
      }
      if (response.status >= 500) reportBackendFailure("server");
      // Include a stalled response body in the deadline, not just its headers.
      // Native JSON upload responses use text; only actual file downloads need
      // ArrayBuffers (which are expensive on some React Native fetch polyfills).
      const body = /^(image\/|application\/(octet-stream|pdf))/i.test(
        response.headers?.get("content-type") ?? "",
      )
        ? await response.arrayBuffer()
        : await response.text();
      // Time for the whole answer, only when the app stayed in front.
      if (
        address.pathname.startsWith("/rest/v1/") &&
        resumes === resumesAtStart
      )
        sample(Date.now() - startedAt);
      return new Response(
        [204, 205, 304].includes(response.status) ? null : body,
        {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        },
      );
    })();
    try {
      return await Promise.race([request, deadline]);
    } finally {
      clearTimeout(timer);
      clearTimeout(retryTimer);
      upstream?.removeEventListener("abort", abort);
    }
  };
  // Several parts of a screen often ask for the same list at the same
  // moment (your requests, bookings, profiles). One identical read already
  // on its way answers all of them.
  type Shared = {
    status: number;
    statusText: string;
    headers: [string, string][];
    body: string | null;
  };
  const inFlight = new Map<string, Promise<Shared>>();
  return async (input, init) => {
    const key = sharedReadKey(origin, input, init);
    if (!key) return send(input, init);
    let shared = inFlight.get(key);
    if (!shared) {
      shared = send(input, init).then(async (response) => ({
        status: response.status,
        statusText: response.statusText,
        headers: Array.from(response.headers.entries()),
        body: [204, 205, 304].includes(response.status)
          ? null
          : await response.text(),
      }));
      inFlight.set(key, shared);
      const done = () => {
        if (inFlight.get(key) === shared) inFlight.delete(key);
      };
      shared.then(done, done);
    }
    const r = await shared;
    return new Response(r.body, {
      status: r.status,
      statusText: r.statusText,
      headers: r.headers,
    });
  };
}

/** Same read, same account and options: safe to answer from one request. */
function sharedReadKey(
  origin: string,
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): string | null {
  if (typeof input !== "string" && !(input instanceof URL)) return null;
  // A caller that can cancel keeps its own request.
  if (init?.signal) return null;
  const address = new URL(input);
  if (address.origin !== origin || !address.pathname.startsWith("/rest/v1/"))
    return null;
  const method = (init?.method ?? "GET").toUpperCase();
  const rpc = address.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/)?.[1];
  const read =
    method === "GET" || (method === "POST" && !!rpc && READ_RPCS.has(rpc));
  if (!read) return null;
  if (init?.body != null && typeof init.body !== "string") return null;
  const headers = Array.from(new Headers(init?.headers).entries()).sort();
  return JSON.stringify([method, address.href, init?.body ?? null, headers]);
}
