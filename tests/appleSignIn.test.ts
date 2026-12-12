import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { appleDisplayName, isAppleCancel } from "../src/utils/appleSignIn";
import {
  appleClientSecret,
  revokeAppleCode,
} from "../supabase/functions/_shared/appleRevoke";

test("Apple's name is used only when Apple sends one", () => {
  assert.equal(
    appleDisplayName({ givenName: " Sree ", familyName: "Raj" }),
    "Sree Raj",
  );
  assert.equal(
    appleDisplayName({ givenName: "Sree", familyName: null }),
    "Sree",
  );
  assert.equal(appleDisplayName({ givenName: " ", familyName: "" }), null);
  assert.equal(appleDisplayName(null), null);
  assert.equal(appleDisplayName(undefined), null);
});

test("cancelling the Apple sheet is not an error", () => {
  assert.equal(isAppleCancel({ code: "ERR_REQUEST_CANCELED" }), true);
  assert.equal(isAppleCancel({ code: "ERR_CANCELED" }), true);
  assert.equal(isAppleCancel(new Error("network")), false);
  assert.equal(isAppleCancel(null), false);
});

async function appleKey() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const der = Buffer.from(
    await webcrypto.subtle.exportKey("pkcs8", pair.privateKey),
  ).toString("base64");
  const pem = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----`;
  return { pem, publicKey: pair.publicKey };
}
const b64url = (s: string) => Buffer.from(s, "base64url");

test("the Apple client secret is a signed ES256 token for com.nearry.app", async () => {
  const { pem, publicKey } = await appleKey();
  const jwt = await appleClientSecret(
    { teamId: "TEAM123456", keyId: "KEY1234567", privateKey: pem },
    1_800_000_000,
  );
  const [h, c, s] = jwt.split(".");
  assert.deepEqual(JSON.parse(b64url(h).toString()), {
    alg: "ES256",
    kid: "KEY1234567",
  });
  assert.deepEqual(JSON.parse(b64url(c).toString()), {
    iss: "TEAM123456",
    iat: 1_800_000_000,
    exp: 1_800_000_300,
    aud: "https://appleid.apple.com",
    sub: "com.nearry.app",
  });
  const ok = await webcrypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    b64url(s),
    new TextEncoder().encode(`${h}.${c}`),
  );
  assert.equal(ok, true);
});

test("revoking skips without Apple keys and otherwise revokes the refresh token", async () => {
  const calls: { url: string; body: string }[] = [];
  const fakeFetch = async (url: string, init: { body: URLSearchParams }) => {
    calls.push({ url, body: init.body.toString() });
    return new Response(
      url.endsWith("/auth/token")
        ? JSON.stringify({ refresh_token: "refresh-1" })
        : "",
      { status: 200 },
    );
  };
  assert.equal(await revokeAppleCode("code-1", null, fakeFetch), "skipped");
  assert.equal(calls.length, 0);
  const { pem } = await appleKey();
  const env = { teamId: "TEAM123456", keyId: "KEY1234567", privateKey: pem };
  assert.equal(await revokeAppleCode("code-1", env, fakeFetch), "revoked");
  assert.equal(calls[0].url, "https://appleid.apple.com/auth/token");
  assert.match(calls[0].body, /grant_type=authorization_code/);
  assert.match(calls[0].body, /code=code-1/);
  assert.match(calls[0].body, /client_id=com.nearry.app/);
  assert.equal(calls[1].url, "https://appleid.apple.com/auth/revoke");
  assert.match(calls[1].body, /token=refresh-1/);
  assert.match(calls[1].body, /token_type_hint=refresh_token/);
});
