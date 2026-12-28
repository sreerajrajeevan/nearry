# Nearry App Store readiness — 27 December 2026

Status, updated 28 December: **not ready to submit for review yet**. Apple membership is active, the App Store record and distribution credentials are configured, and signed build preparation has started. The native crash has been repaired, but the stronger simulator check must also prove that startup leaves the splash screen. No App Store upload or review submission has been completed. This audit does not guarantee App Review approval.

## Fixed in this branch

- Launcher icon generation now emits a 1024×1024 RGB PNG with no alpha channel; Android adaptive icon transparency is retained.
- iOS production preflight no longer incorrectly requires Android's Firebase file. Android still fails without a valid Firebase file, and unknown platform names fail closed.
- Added the `app-store` EAS profile: production backend/settings, public-release checks, Xcode 26.2 and automatic build-number increments inherited from production. An unsigned `app-store-simulator` profile uses the same production checks and pinned image without needing membership. Android profiles are unchanged.
- Corrected in-app privacy text to disclose private business contact phone numbers; the matching getnearry.com page is published and verified live.
- Stabilized the upload-retry regression test by waiting for the queue completion event instead of a 20 ms sleep.
- Deployed the existing authenticated `revoke-apple` server function. Apple key configuration and real revocation remain pending.
- Corrected App Store privacy guidance: in-app messages are Emails or Text Messages; chat voice recordings are Audio Data; business verification also collects Phone Number.

## Evidence already available

- Two EAS simulator builds finished on 19 December: `1387a617-0a3b-4a56-9d37-7920e694293b` and `c91f30a5-959c-49cd-b074-98e3842dafe0`. These predate the latest main.
- Latest main: TypeScript passed; 595 tests passed, 12 PostGIS-dependent tests skipped. No failures. This branch: TypeScript passed; 601 tests passed, 12 skipped, no failures. These automated checks do not exercise real Apple services or physical cameras.
- Production EAS has backend URL/public key, Expo project ID, operator/support contact and Sentry DSN configured. No key values belong in this report.
- Live Supabase `/auth/v1/settings` on 27 December: Google and email enabled; **Apple disabled**. An Apple button in the binary will not make sign-in work until this is configured.
- [Store listing copy and review instructions](app-store-listing.md) are prepared for entry after activation.
- Source review: native Apple sign-in with nonce, in-app account deletion, report/block controls, text moderation and permission purpose strings are implemented. iOS ad requests are disabled in both settings and SDK initialization paths. This is implementation evidence, not a signed-device test result.
- Apple membership and App Store Connect API access are active for Sreeraj K, team SZZD8M3846. Nearry App Store record 6853052987 exists, version 0.1.0. Distribution signing credentials are stored in Expo; the upload API key remains in private local storage. Store copy, Social Networking/Lifestyle categories, privacy/deletion URLs and the adult-only 18+ override are saved. Regional equivalent ratings vary; older OS versions show 17+.

## Remaining before submission

1. Registration, Sign in with Apple/push capabilities, distribution certificate/profile and the App Store record are complete. Separate APNs and Apple revocation service keys still require configuration.
2. Enable Supabase Apple provider with client ID `com.nearry.app`. Configure the Apple revocation key on the server and deploy `revoke-apple`. Never embed a `.p8`, API key or signing secret in the app or repository.
3. Build using `eas build -p ios --profile app-store`; upload to TestFlight. Inspect the signed artifact's SDK version, entitlements, privacy manifest and production backend. The simulator build is not eligible for App Store upload.
4. On a real iPhone: Apple Hide My Email, repeat sign-in, Google, email delivery to an independent address, permission denial, posting/uploading, join approval/rejection, group chat/voice, business booking/pass/scanner, report/block and Apple account deletion including actual token revocation. Include a small-screen iPhone and poor/offline network. Record any failures before review.
5. Validate both reviewer accounts against the live backend. Keep passwords only in App Store Connect review fields. Use controlled future plans and a confirmed booking so review can exercise both roles; do not invent engagement or label fake users as real.
6. Capture screenshots from the actual iOS build. Fill store description, privacy answers, adult age-rating questionnaire, availability, content rights, review notes and support/privacy URLs. Confirm trading status/required disclosures for the intended territories. Do not fabricate owner contact details.
7. The corrected public privacy page is published and verified; privacy, terms and deletion pages return HTTP 200 without login. Verify the support mailbox and keep future policy exports in sync. Once Apple assigns the numeric app ID, add the App Store destination to the shared-plan landing page; do not ship a made-up store URL.
8. Final review: remove development/demo content and unfinished features from the review path, check the backend deletion/retention workers, verify the moderation queue and support mailbox are monitored, then submit the tested build. Public release follows Apple's approval.

- Icon source asset checked: 1024×1024, no alpha channel after regenerating.

## References checked

- [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/): completeness, UGC moderation, login services, privacy and deletion.
- [Account deletion](https://developer.apple.com/help/app-store-connect/manage-app-information/offering-account-deletion-in-your-app/): revoke Apple tokens when deleting an Apple-created account.
- [App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/): includes non-SMS private messages and partner data collection.
- [SDK requirement effective April 2026](https://developer.apple.com/news/?id=ueeok6yw): iOS 26 SDK or later.
- [Expo build images](https://docs.expo.dev/build-reference/infrastructure/): pinned Xcode 26.2 image, rather than a moving latest alias.

## Muse's additional findings checked

| Finding | Current evidence and action |
| --- | --- |
| Missing legal contact | Not reproduced: both variables exist in the production EAS environment. The iOS public preflight passed with that environment. |
| Missing public policy | Not reproduced: privacy, terms and deletion URLs at getnearry.com returned HTTP 200 without authentication on 27 December. Corrected business-phone wording is published and verified on getnearry.com. |
| Reviewer experience | Real concern. Both review accounts are provisioned in Auth (read-only live count: 2). Both restricted roles, manual area selection and a future booking must still be checked on the signed build. Never create fake public engagement to fill a feed. |
| No age gate | Incorrect for current source: BirthdayField and ageFromBirthday enforce ages 18–100 in onboarding; profile completion is required before creating/joining plans. It is self-declared age, not independently verified age. Adults-only positioning is not a guarantee that no minor can misrepresent their age. |
| Bundled iOS AdMob | Addressed: iOS autolinking now excludes Google Mobile Ads; ad components/SDK modules are Android-specific so Metro does not import them on iOS. Resolver output confirms AdMob absent on iOS and present on Android. Sentry remains and must be disclosed. Inspect the final native artifact too. |
| iPhone required update dead end | Fixed: no mandatory iPhone gate until EXPO_PUBLIC_IOS_APP_STORE_URL is a valid apps.apple.com app URL. After Apple assigns the ID, configure it and rebuild. Then Update now opens that URL; failures show a retryable error instead of an unhandled rejection. Android retains its Play flow. The unused native iOS in-app-update module is excluded. |
| Backend moderation / Apple revocation | Apple revocation endpoint deployed, 401 without authentication; Apple keys and real revocation pending. Live text-filter function and 65 terms are present, and all eight original triggers are enabled. The read-only check found missing ticket filters; migration 00090 repaired both and a follow-up read confirmed they are enabled. A prohibited/benign phrase check returned true/false as expected. |
| Production demo/sample paths | iOS release welcome screen no longer exposes the sample preview. Android preview is unchanged and explicitly labelled Demo / Nothing is saved. Live services do not fall back to demo data on failures. The live aggregate count found zero upcoming open plans whose titles contain sample/demo. This is not an exhaustive audit of every account or uploaded image; final review is still needed. |

## Final unsigned build evidence

The full PR code at `ecb52dddd81edbe1af24a983a2ba1d7a4cfe810d` passed the EAS iPhone simulator build `cce09b2c-aaa5-431b-a05f-7f99cb132c73` on 27 December. Build logs report no error-level events. This validates native compilation, not a physical-device login, push or deletion test.

## Simulator launch crash — 28 December follow-up

The separate GitHub launch test exposed a real crash after successful compilation: the generated RCTThirdPartyComponentsProvider still registered AdMob views after their native library had been excluded. Adding explicit iOS null platforms in react-native.config.js keeps React Native codegen and Expo autolinking consistent. A regression generates the actual provider and checks that ad views are absent while required components remain. The native launch check is retained and also recognizes uncaught native exceptions. A fresh launch-check result is required before upload.

## Startup smoke-test follow-up

The native crash fix passed compilation and kept the process alive in run 52268688964. Visual inspection still showed the native splash screen, and logs exposed missing Keychain entitlements in the unsigned simulator app. The simulator workflow now asks Xcode for a local ad-hoc signature with the application identity needed by Keychain, waits up to 60 seconds, and requires the app to report that the launch overlay has finished. A first-boot SpringBoard launch rejection receives one retry and system logs; crashes are never retried or ignored. A living process alone is no longer sufficient for a pass. No production secure-storage fallback or security bypass was added.

## Store preparation on 28 December

The 18-type App Privacy declaration was completed and published with owner approval, including public business address and booking history, account-linked feature data, and unlinked crash/performance diagnostics. The listing is not submitted. Signed iOS build 726431b5-b847-4361-917b-8a04be00d778 (0.1.0 build 2, commit d5a9f6a) completed. Archive inspection confirms iOS 26.2 SDK, production APNs and Sign in with Apple entitlements, correct bundle/team, no debugging entitlement, and no AdMob native framework. Upload remains held for successful launch verification and Apple service configuration.
