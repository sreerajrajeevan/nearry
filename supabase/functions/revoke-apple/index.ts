// Revokes the caller's Sign in with Apple grant before account deletion.
// Deploy with JWT verification on (the default): only signed-in people call it.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { appleEnvFrom, revokeAppleCode } from "../_shared/appleRevoke.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization");
  if (!url || !anonKey || !authorization)
    return json({ error: "unauthorized" }, 401);
  const db = createClient(url, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return json({ error: "unauthorized" }, 401);
  if (!data.user.identities?.some((i) => i.provider === "apple"))
    return json({ result: "skipped" });
  let code = "";
  try {
    code = String((await req.json())?.code ?? "").trim();
  } catch {
    // handled below
  }
  if (!code || code.length > 2000) return json({ error: "missing code" }, 400);
  try {
    const result = await revokeAppleCode(
      code,
      appleEnvFrom((name) => Deno.env.get(name)),
      (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(10_000) }),
    );
    return json({ result });
  } catch (e) {
    console.error("apple revoke failed", (e as Error).message);
    return json({ error: "revoke failed" }, 502);
  }
});
