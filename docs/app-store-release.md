# App Store release checklist

The iOS implementation is on `main`. See [the current readiness audit](app-store-readiness-2026-12-27.md) for verified checks and remaining blockers. A simulator pass is not proof that Apple sign-in, push or deletion works on a signed device build.

## What the app already handles

| Apple rule | How Nearry meets it |
| --- | --- |
| 4.8 Login services | Sign in with Apple on iPhone, above Google, using the official Apple button |
| 5.1.1(v) Account deletion | Settings → Delete my account; Apple accounts also revoke Nearry's Apple access |
| 5.1.1 Purpose strings | Location (while using only), camera (selfie + booking passes) and photos explain why; no Face ID, no background location |
| 5.1.1(iv) Permission prompts | Custom screens before a system prompt say "Continue" / "Not now", never "Allow"; location is optional (area can be chosen by hand) |
| 1.2 User-generated content | Terms with prohibited content, Report, Block, admin moderation, and an automatic offensive-words filter |
| Privacy manifest | Required-reason APIs declared, no tracking, no tracking domains |
| Export compliance | `ITSAppUsesNonExemptEncryption = NO` (standard HTTPS only) |
| 3.1 Payments | No digital goods are sold; offers are paid at the venue (real-world services), so no In-App Purchase is needed |
| 2.1 Reviewer access | Password review accounts (personal + business) and a sample booking pass |

## Before enrollment

Generate the app icons, then build the unsigned app for the simulator.

```sh
npm run assets
eas build -p ios --profile app-store-simulator
```

Use the build ID shown by EAS to install that artifact on a Mac with Xcode and
an iPhone Simulator runtime.

```sh
eas build:run -p ios --id <simulator-build-id>
```

The `app-store-simulator` profile uses production public settings and the same
release preflight as the store build, but does not need signing. The older
`ios-simulator` profile remains available for preview/demo navigation. Neither
proves that Apple sign-in, token revocation or push works: verify those in TestFlight.

## 1. Apple Developer account

1. Enrol at developer.apple.com (individual, or organization if you want the
   seller name to read "Nearry"; organization needs a D-U-N-S number).
2. Accept the Program License Agreement and, in App Store Connect →
   Business, the Free Apps agreement. Add tax and banking only if you later
   sell anything.

## 2. Supabase: turn on Apple sign-in

Supabase → Authentication → Sign In / Providers → **Apple** → enable.
- Client IDs: `com.nearry.app`
- Secret key: leave empty (native iPhone sign-in does not need it).

## 3. Apple key for revoking access on deletion

1. Certificates, Identifiers & Profiles → Keys → **+** → enable "Sign in with
   Apple", primary App ID `com.nearry.app` → download the `.p8` (only once).
2. Supabase → Edge Functions → Secrets: `APPLE_TEAM_ID`, `APPLE_KEY_ID`,
   `APPLE_PRIVATE_KEY` (paste the whole `.p8` text yourself).
3. Deploy: `supabase functions deploy revoke-apple` (JWT verification stays on).

Without these three secrets deletion still works but Apple access is not
revoked — finish this before submitting. Confirm that the function is deployed
and that the live `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` are
present. A successful HTTP call returning `skipped` is not a successful Apple
revocation; verify `result: revoked` with a controlled Apple test account.

## 4. EAS build settings

The Android release builds in GitHub Actions; iPhone builds run on EAS's Macs,
so the EAS **production** environment needs the same public values. In
expo.dev → project → Environment variables (production), set:
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`,
`EXPO_PUBLIC_SUPPORT_EMAIL`, `EXPO_PUBLIC_LEGAL_OWNER`,
`EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_ENVIRONMENT`,
`EXPO_PUBLIC_EAS_PROJECT_ID` and (secret) `SENTRY_AUTH_TOKEN`.
`eas.json` already sets email sign-in, reviewer login and the share URL. The
`app-store` profile inherits those production settings, enables the public-release
preflight and pins Xcode 26.2. iOS does not require `GOOGLE_SERVICES_JSON`; that
file configures Android Firebase only. APNs credentials must be configured separately.

Then:

```sh
eas build -p ios --profile app-store
eas submit -p ios --profile app-store --id <signed-production-build-id>
```

Nearry's App Store Connect record is `6853052987`, bundle `com.nearry.app`,
Apple team `SZZD8M3846`. Distribution certificate and provisioning credentials
were configured in Expo on 28 December 2026. Keep upload API credentials outside
the repository; provide them privately when submitting. The submit profile
contains public destination IDs only. An APNs key is separate from the App Store
Connect upload key and the Sign in with Apple revocation key.

## 5. Test on a real iPhone (TestFlight) before submitting

- Sign in with Apple: new account (choose "Hide My Email"), then sign out and in again.
- Google sign-in and email code sign-in.
- Location: Allow, and separately "Don't Allow" — the app must still work with a typed area.
- Notifications prompt: "Not now" leaves the app usable.
- Camera: verification selfie and Scan pass; photo picker for a post.
- Post a plan, request to join, chat, book an offer, show and scan a pass.
- Type an offensive word in a post title: it must refuse with "Please remove offensive words."
- Delete an Apple-made test account: Apple asks to confirm, deletion completes.
- Run on the smallest supported iPhone (SE size) and the largest: no clipped text.
- On an iPad the app opens in iPhone mode; check it does not crash.

## 6. App Store Connect app record

- Name: Nearry · Bundle ID: `com.nearry.app` · SKU: `nearry-ios` · Primary language: English (U.K.) or (U.S.)
- Category: Social Networking (secondary: Lifestyle)
- Privacy policy URL: https://getnearry.com/privacy.html
- Support URL: https://getnearry.com · Marketing URL (optional): https://getnearry.com
- Copyright: `2026 <owner name>`
- Description, keywords and promo text: use `docs/app-store-listing.md`
  (keywords ≤ 100 characters, e.g. `plans,meetup,nearby,friends,sports,events,offers,local,activities,games`).
- After merging this branch, re-export the website legal pages
  (`npm run legal:export`) so getnearry.com/privacy.html shows the current policy with the Sign in with Apple section.

## 7. App Privacy ("nutrition label")

The first iOS release excludes Google Mobile Ads from native autolinking and uses
Android-only ad components/SDK code. Verify
on the signed build that ads do not initialize and the installed SDKs match this
disclosure. Revisit the privacy answers and tracking permissions before enabling
ads on iOS.

Data linked to the user, used for App Functionality unless noted:

| Apple data type | Why |
| --- | --- |
| Contact info → Name, Email address | Account, display name |
| Contact info → Phone number | Private business-verification contact |
| Contact info → Physical address | Public business venue address submitted for verification |
| User content → Photos or Videos, Other user content, Customer support | Uploaded photos, profiles, plans, offers, reports and verification proof |
| User content → Emails or Text Messages | In-app chat content, sender and recipients (also applies to non-SMS chat) |
| User content → Audio Data | Recorded voice messages sent in chats |
| Location → Precise location, Coarse location | Optional nearby results and chosen area |
| Identifiers → User ID | Account |
| Identifiers → Device ID | Push notification token (not for ads) |
| Usage data → Product interaction | Join requests, bookings, read states |
| Purchases → Purchase history | Claimed offers and business booking records; no payment-card data |
| Sensitive info → none (gender and age are "Other data types") |
| Other data → Other data types | Gender, self-declared age, business details, verification selfie/proof (also App Functionality + fraud prevention) |
| Diagnostics → Crash data, Performance data | Sentry, **not linked** to the user |

Apple explicitly includes non-SMS private messages under Emails or Text Messages:
[App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/).
Do not answer based only on this table: verify the final signed build, backend and
third-party SDK behavior. Keep this table in step with `docs/play-data-safety.md`.

## 8. Age rating

Answer the questionnaire honestly; Nearry is for adults:
- User-generated content, messaging/chat with strangers, social features: **Yes**
- Unrestricted web access, gambling, contests: No
- Content controls: Report, Block, moderation, filter: Yes
- Set the age rating to **18+** (Nearry's terms require 18+).

## 9. App Review information

Sign-in required: **Yes**. Give both review accounts (passwords typed by you,
never committed):

- Personal: `nearry.play.personal@example.invalid`
- Business: `nearry.play.business@example.invalid`

Review notes (paste and fill in):

> Nearry helps adults find nearby plans and local business offers.
> To sign in with a review account: Log in → type the review email → tap
> "Continue with email" → a password field appears → enter the password above. Real users sign in with Apple,
> Google or a 6-digit email code.
> The business account is already verified so offers can be published.
> Booking pass test: the personal account has a confirmed booking. Open
> Activity → Show pass. On the business account open Messages → Scan pass and
> scan it, or type the code shown (NR-XXXXXX).
> Location is optional: choose an area by name when asked.
> Payments are made in person at the venue; the app sells no digital goods.
> Account deletion: Profile → Settings → Delete my account.
> Objectionable content: Report and Block are on posts, offers, venues,
> profiles and chat messages; offensive words are blocked when saving; reports are reviewed by
> the Nearry team.

Before submitting, sign in with both accounts on the TestFlight build and make
sure the sample booking exists and its slot is in the future (Apple can take a
few days to review).

## 10. Screenshots

Required: 6.9-inch iPhone, **1320 × 2868** (or 1290 × 2796), 3–10 images,
portrait. iPad screenshots are not needed (`supportsTablet` is false). Use the
same scenes as the Play listing: Home, plan details, Activity/booking pass,
chat, business dashboard.

## Moderation before submission

Confirm the production word filter is enabled. Test a report and a block with
controlled accounts and verify the report appears in the admin queue. The filter
covers text. Review reported photos and other media through the moderation queue.
The operator needs to monitor the published support mailbox and respond to
reports promptly. [App Review guideline 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content)
