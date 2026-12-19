# Server workers and business review

Apply all current forward migrations (including 00050 and 00052–00054) before deploying these functions. These are server processes; their secrets must never be included in Expo environment variables or app code.

## Configuration

Hosted Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to functions. Set these additional secrets in the Supabase dashboard or CLI:

| Secret                         | Used by                     | Value                                                                                |
| ------------------------------ | --------------------------- | ------------------------------------------------------------------------------------ |
| `PUSH_DISPATCH_SECRET`         | send-push                   | Random server-only dispatch secret                                                   |
| `VERIFICATION_DISPATCH_SECRET` | notify-verification         | A separate random dispatch secret                                                    |
| `ADMIN_CONSOLE_URL` | notify-verification / review-verification | HTTPS hosted admin dashboard; no bearer proof tokens |
| `RESEND_API_KEY`               | notify-verification         | Resend email API key                                                                 |
| `ADMIN_EMAIL`                  | notify-verification         | The reviewer recipient                                                               |
| `VERIFICATION_FROM_EMAIL`      | notify-verification         | A sender allowed by your Resend account, e.g. `Nearry <review@your-verified-domain>` |
| `APPLE_TEAM_ID`                | revoke-apple                | Apple Developer Team ID (10 characters)                                              |
| `APPLE_KEY_ID`                 | revoke-apple                | Key ID of the Sign in with Apple key (.p8)                                           |
| `APPLE_PRIVATE_KEY`            | revoke-apple                | Full contents of the .p8 key; without these three, revocation is skipped            |

Deploy from the project root:

```sh
supabase functions deploy send-push --no-verify-jwt
supabase functions deploy notify-verification --no-verify-jwt
supabase functions deploy review-verification --no-verify-jwt
supabase functions deploy revoke-apple
```

`revoke-apple` keeps JWT verification on: the app calls it as the signed-in person just before account deletion, with a fresh Apple authorization code, and it revokes Nearry's Apple access (App Review guideline 5.1.1(v)). For the other functions, JWT verification is disabled because schedulers and emailed links do not carry a user's JWT. The two workers require their exact `x-dispatch-secret` header. The old public review endpoint is a static dashboard handoff; it performs no database reads, proof signing or decisions. Admin actions require the dashboard's authenticated allowlist and MFA checks. Do not disable these application checks.

## Scheduler

Configure a trusted scheduler to POST every minute to:

- `<SUPABASE_URL>/functions/v1/send-push` with `x-dispatch-secret: <PUSH_DISPATCH_SECRET>`.
- `<SUPABASE_URL>/functions/v1/notify-verification` with `x-dispatch-secret: <VERIFICATION_DISPATCH_SECRET>`.

Store headers in the scheduler's secret store. Neither endpoint accepts client-supplied recipients or proof paths. Separately run `close_expired_posts()` and `expire_booking_holds()` every minute with a trusted service role. This repository does not enable or change production schedules automatically.

The verification worker claims at most 10 jobs per run, leases for five minutes, and retries up to eight claims within seven days. Inspect `verification_review_jobs.last_error`, `attempts`, and `sent_at` when mail fails; exhausted or expired jobs require operator attention. Investigate the error before manually resetting attempts/next_attempt_at. Email delivery is at least once: if sending succeeds but saving the acknowledgement fails, a later retry may send the same review link again. A dashboard decision itself is single-use and atomic.

## Review lifecycle

1. Owner uploads a JPEG, PNG, or WebP image to private `verification_docs`, then calls `submit_verification`.
2. The transaction queues a private review job. No HTTP call or `pg_net` extension is needed; a mail outage does not undo submission.
3. Worker emails a link, without copying the private proof into an attachment. The link opens the admin dashboard, where a reviewer signs in with MFA. Proof URLs are minted for 60 seconds after authorization and an audit write.
4. Only an authorized dashboard decision changes status. Approval requires checking the submitted business location and map pin; rejection requires a reason. The decision and in-app notification commit atomically.
5. Replayed decisions and superseded submissions are rejected. Old email URLs remain safe handoffs and confer no authority.


## Release verification

Use a staging Supabase project and test mailbox first. Confirm unauthorized worker POSTs return 401, a pending upload queues one job, opening a review link changes nothing, approval/rejection notifies the owner once, a rejection can be resubmitted, and an old link cannot decide the new proof. Verify the actual mail sender, Storage access, Realtime, and device push separately. Automated tests do not send email or push, and do not modify a deployed project.

## Place suggestions

The new authenticated `place-autocomplete` function supports Google Places suggestions and selected-place details with a server-only `GOOGLE_PLACES_API_KEY`. See [activation and rollout](../../docs/google-places.md). The legacy authenticated `place-search` function is configured separately from scheduled workers. It uses `GEOAPIFY_API_KEY` (server only) and migration `00019`; no dispatch secret or scheduler is needed. See [place search setup](../../docs/place-search.md) for deployment, quota controls and the provider adapter contract.

## Account maintenance and push receipts

For the account-safety release, apply migrations 00024 and 00025 before deploying the updated `send-push` and new `account-maintenance` functions. Account maintenance requires its own server-only `ACCOUNT_MAINTENANCE_SECRET` and trusted POST schedule with that `x-dispatch-secret`. Push uses the existing `PUSH_DISPATCH_SECRET`; optionally set server-only `EXPO_ACCESS_TOKEN` when Expo enhanced push security is enabled. Neither endpoint accepts a client-selected user, recipient, message or deletion target. See [full rollout, moderation and deletion monitoring](../../docs/account-safety-rollout.md).


November reliability update: redeploy send-push, account-maintenance, place-search, place-autocomplete, admin-console, notify-verification and review-verification after migrations 00050 and 00052–00054. Set ADMIN_CONSOLE_URL to the HTTPS hosted dashboard. Old review emails no longer grant access or decisions; the reviewer signs in with MFA. Sender/message push previews match the in-app notices; this is an intentional product choice, not generic push content. Review existing schedules using ../ops/verify-maintenance.sql; missing hosted setup can use ../ops/setup-maintenance.sql after matching Vault secrets are configured.
