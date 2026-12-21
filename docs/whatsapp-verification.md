# WhatsApp profile verification

Nearry receives the user's message through Meta's WhatsApp Cloud API. It never sends an SMS or a WhatsApp reply.

1. Connect a Nearry WhatsApp Business number to a Meta app that receives Cloud API messages.
2. Apply migration 00085. Set the Supabase Edge Function secrets `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and `WHATSAPP_SENDER_HASH_SECRET`. Use an independent, stable random secret for the sender hash. Rotating it without a migration breaks deduplication across existing and new records.
3. Deploy `whatsapp-verification` with `--no-verify-jwt`. The handler checks Meta's signature over the raw request before processing messages. Set the callback to the deployed function URL, configure the same verify token in Meta, and subscribe the WhatsApp business account to the `messages` webhook.
4. Set `EXPO_PUBLIC_VERIFICATION_WHATSAPP_NUMBER` to the public business number in international digits only and rebuild. Leave it blank until the webhook is configured.
5. Verify on a test account. Send the prefilled message, return to Nearry, and check that only the WhatsApp step completes. Confirm that the public badge requires approved selfie review as well.

Codes expire in ten minutes and can be redeemed once. The same WhatsApp sender cannot verify multiple accounts. The app does not use WhatsApp as a sign-in method.
