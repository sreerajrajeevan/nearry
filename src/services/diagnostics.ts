type Reporter = (error: Error, where: string) => void;
let reporter: Reporter = () => {};
const last = new Map<string, number>();
export function configureDiagnostics(next: Reporter) {
  reporter = next;
}
/** Static categories only: no endpoint IDs, request bodies, user input or credentials. */
const seen = new Map<string, number>();
export function reportBackendFailure(kind: "timeout" | "server" | "query") {
  const now = Date.now();
  // A failed screen load is usually the same server error or timeout the
  // transport has just recorded; count that once, not twice.
  if (
    kind === "query" &&
    ["server", "timeout"].some((k) => now - (seen.get(k) ?? -Infinity) < 30_000)
  )
    return;
  seen.set(kind, now);
  if (now - (last.get(kind) ?? 0) < 60_000) return;
  last.set(kind, now);
  try {
    reporter(new Error("Backend " + kind), "backend-" + kind);
  } catch {}
}
