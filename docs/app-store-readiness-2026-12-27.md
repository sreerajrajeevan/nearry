# Nearry App Store readiness — 27 December 2026

Status: **not ready to submit for review yet**. The unsigned simulator builds on 19 December passed, but Apple membership is pending and no signed iOS production build exists. The latest main is `7b85449` (PR #148). This audit does not guarantee App Review approval.

## Fixed in this branch

- iOS production preflight no longer incorrectly requires Android's Firebase file. Android still fails without a valid Firebase file, and unknown platform names fail closed.
- Added the `app-store` EAS profile: production backend/settings, public-release checks, Xcode 26.2 and automatic build-number increments inherited from production. An unsigned `app-store-simulator` profile uses the same production checks and pinned image without needing membership. Android profiles are unchanged.
- Corrected privacy text to disclose private business contact phone numbers.
- Stabilized the upload-retry regression test by waiting for the queue completion event instead of a 20 ms sleep.
- Deployed the existing authenticated `revoke-apple` server function. Apple key configuration and real revocation remain pending.
- Corrected App Store privacy guidance: in-app messages are Emails or Text Messages; chat voice recordings are Audio Data; business verification also collects Phone Number.

## Evidence already available

- Two EAS simulator builds finished on 19 December: `1387a617-0a3b-4a56-9d37-7920e694293b` and `c91f30a5-959c-49cd-b074-98e3842dafe0`. These predate the latest main.
- Latest main: TypeScript passed; 595 tests passed, 12 PostGIS-dependent tests skipped. No failures. This branch: TypeScript passed; 596 tests passed, 12 skipped, no failures. These automated checks do not exercise real Apple services or physical cameras.
- Production EAS has backend URL/public key, Expo project ID, operator/support contact and Sentry DSN configured. No key values belong in this report.
- Live Supabase `/auth/v1/settings` on 27 December: Google and email enabled; **Apple disabled**. An Apple button in the binary will not make sign-in work until this is configured.
- Source review: native Apple sign-in with nonce, in-app account deletion, report/block controls, text moderation and permission purpose strings are implemented. iOS ad requests are disabled in both settings and SDK initialization paths. This is implementation evidence, not a signed-device test result.
- App Store Connect terms were accepted with owner approval; the developer portal still shows Pending / Purchase your membership. Apple says processing may take up to 48 hours after purchase. Do not pay twice if already paid.

## Remaining before submission

1. Membership activation. Then register `com.nearry.app`, enable Sign in with Apple and push, create distribution/profile/APNs credentials, and create the Nearry App Store Connect record.
2. Enable Supabase Apple provider with client ID `com.nearry.app`. Configure the Apple revocation key on the server and deploy `revoke-apple`. Never embed a `.p8`, API key or signing secret in the app or repository.
3. Build using `eas build -p ios --profile app-store`; upload to TestFlight. Inspect the signed artifact's SDK version, entitlements, privacy manifest and production backend. The simulator build is not eligible for App Store upload.
4. On a real iPhone: Apple Hide My Email, repeat sign-in, Google, email delivery to an independent address, permission denial, posting/uploading, join approval/rejection, group chat/voice, business booking/pass/scanner, report/block and Apple account deletion including actual token revocation. Include a small-screen iPhone and poor/offline network. Record any failures before review.
5. Validate both reviewer accounts against the live backend. Keep passwords only in App Store Connect review fields. Use controlled future plans and a confirmed booking so review can exercise both roles; do not invent engagement or label fake users as real.
6. Capture screenshots from the actual iOS build. Fill store description, privacy answers, adult age-rating questionnaire, availability, content rights, review notes and support/privacy URLs. Confirm trading status/required disclosures for the intended territories. Do not fabricate owner contact details.
7. Re-export and publish the updated public privacy page. Verify the existing website, deletion page and support address are reachable without login. Once Apple assigns the numeric app ID, add the App Store destination to the shared-plan landing page; do not ship a made-up store URL.
8. Final review: remove development/demo content and unfinished features from the review path, check the backend deletion/retention workers, verify the moderation queue and support mailbox are monitored, then submit the tested build. Public release follows Apple's approval.

## References checked

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/): completeness, UGC moderation, login services, privacy and deletion.
- [Account deletion](https://developer.apple.com/help/app-store-connect/manage-app-information/offering-account-deletion-in-your-app/): revoke Apple tokens when deleting an Apple-created account.
- [App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/): includes non-SMS private messages and partner data collection.
- [SDK requirement effective April 2026](https://developer.apple.com/news/?id=ueeok6yw): iOS 26 SDK or later.
- [Expo build images](https://docs.expo.dev/build-reference/infrastructure/): pinned Xcode 26.2 image, rather than a moving latest alias.
