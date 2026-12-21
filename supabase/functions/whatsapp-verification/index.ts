import { createClient } from "https://esm.sh/@supabase/supabase-js@2.118.0";

const appSecret = Deno.env.get("WHATSAPP_APP_SECRET");
const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
const phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
const senderSecret = Deno.env.get("WHATSAPP_SENDER_HASH_SECRET");
const encoder = new TextEncoder();
const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function hmacKey(secret: string, usage: KeyUsage) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

type Webhook = {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        messages?: { from?: string; type?: string; text?: { body?: string } }[];
      };
    }[];
  }[];
};

Deno.serve(async (req) => {
  if (!appSecret || !verifyToken || !phoneId || !senderSecret)
    return new Response(null, { status: 503 });
  if (req.method === "GET") {
    const query = new URL(req.url).searchParams;
    const challenge = query.get("hub.challenge");
    return query.get("hub.mode") === "subscribe" &&
      query.get("hub.verify_token") === verifyToken &&
      challenge
      ? new Response(challenge)
      : new Response(null, { status: 403 });
  }
  if (req.method !== "POST") return new Response(null, { status: 405 });

  const signature = req.headers
    .get("x-hub-signature-256")
    ?.match(/^sha256=([a-f0-9]{64})$/i)?.[1];
  if (!signature) return new Response(null, { status: 401 });
  const body = await req.arrayBuffer();
  if (body.byteLength > 512 * 1024) return new Response(null, { status: 413 });
  const bytes = Uint8Array.from(signature.match(/../g)!, (value) =>
    parseInt(value, 16),
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(appSecret, "verify"),
    bytes,
    body,
  );
  if (!valid) return new Response(null, { status: 401 });

  let event: Webhook;
  try {
    event = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (event?.object !== "whatsapp_business_account") return new Response("OK");
  const senderKey = await hmacKey(senderSecret, "sign");
  for (const entry of event.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (
        change.field !== "messages" ||
        change.value?.metadata?.phone_number_id !== phoneId
      )
        continue;
      for (const message of change.value.messages ?? []) {
        if (
          message.type !== "text" ||
          !message.from ||
          message.from.length > 128
        )
          continue;
        const code = message.text?.body
          ?.trim()
          .match(
            /^NEARRY VERIFY ([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/,
          )?.[1];
        if (!code) continue;
        const hash = await crypto.subtle.sign(
          "HMAC",
          senderKey,
          encoder.encode(message.from),
        );
        const senderHash = Array.from(new Uint8Array(hash), (value) =>
          value.toString(16).padStart(2, "0"),
        ).join("");
        const { error } = await db.rpc("complete_profile_whatsapp_check", {
          p_code: code,
          p_sender_hash: senderHash,
        });
        if (error) return new Response(null, { status: 503 });
      }
    }
  }
  return new Response("OK");
});
