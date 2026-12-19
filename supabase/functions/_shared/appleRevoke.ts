// Revokes a Sign in with Apple grant when someone deletes their account
// (App Review guideline 5.1.1(v)). Runs only with the Apple key secrets set;
// without them it reports "skipped" and account deletion carries on.

export const APPLE_CLIENT_ID = "com.nearry.app";
const APPLE = "https://appleid.apple.com";

export type AppleEnv = { teamId: string; keyId: string; privateKey: string };
type FetchFn = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: URLSearchParams;
  },
) => Promise<Response>;

export function appleEnvFrom(get: (name: string) => string | undefined) {
  const teamId = get("APPLE_TEAM_ID")?.trim();
  const keyId = get("APPLE_KEY_ID")?.trim();
  const privateKey = get("APPLE_PRIVATE_KEY")?.replace(/\\n/g, "\n").trim();
  return teamId && keyId && privateKey ? { teamId, keyId, privateKey } : null;
}

const encode = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const encodeJson = (value: unknown) =>
  encode(new TextEncoder().encode(JSON.stringify(value)));

/** Short-lived ES256 client secret signed with the Apple .p8 key. */
export async function appleClientSecret(
  env: AppleEnv,
  nowSeconds: number,
): Promise<string> {
  const der = env.privateKey
    .replace(/-----[^-]+-----/g, "")
    .replace(/\s+/g, "");
  const raw = Uint8Array.from(atob(der), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    raw,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const head = encodeJson({ alg: "ES256", kid: env.keyId });
  const claims = encodeJson({
    iss: env.teamId,
    iat: nowSeconds,
    exp: nowSeconds + 300,
    aud: APPLE,
    sub: APPLE_CLIENT_ID,
  });
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${head}.${claims}`),
  );
  return `${head}.${claims}.${encode(new Uint8Array(signature))}`;
}

/** Exchanges a fresh authorization code for its refresh token and revokes it. */
export async function revokeAppleCode(
  code: string,
  env: AppleEnv | null,
  fetchFn: FetchFn,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<"revoked" | "skipped"> {
  if (!env) return "skipped";
  const secret = await appleClientSecret(env, nowSeconds);
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  const tokenResponse = await fetchFn(`${APPLE}/auth/token`, {
    method: "POST",
    headers,
    body: new URLSearchParams({
      client_id: APPLE_CLIENT_ID,
      client_secret: secret,
      code,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenResponse.ok)
    throw new Error(`Apple token exchange failed (${tokenResponse.status})`);
  const tokens = await tokenResponse.json();
  const token = tokens.refresh_token ?? tokens.access_token;
  if (!token) throw new Error("Apple returned no token to revoke");
  const revokeResponse = await fetchFn(`${APPLE}/auth/revoke`, {
    method: "POST",
    headers,
    body: new URLSearchParams({
      client_id: APPLE_CLIENT_ID,
      client_secret: secret,
      token,
      token_type_hint: tokens.refresh_token ? "refresh_token" : "access_token",
    }),
  });
  if (!revokeResponse.ok)
    throw new Error(`Apple revoke failed (${revokeResponse.status})`);
  return "revoked";
}
