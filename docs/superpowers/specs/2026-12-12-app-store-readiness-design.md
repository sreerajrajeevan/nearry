# App Store readiness — design (short)

## Intent
Nearry is live on Google Play. Sree wants the first App Store submission to pass
review the first time, and the work done before the Apple developer account
exists, so that afterwards only build, upload and store forms remain.

## Goals
- Remove every known rejection risk found in the audit of the generated iOS
  project (Info.plist, entitlements) and the app's flows.
- Keep Android behaviour unchanged.
- A checklist doc that covers everything that can only be done once the
  account exists.

## Non-goals / anti-goals
- No iPad layout (supportsTablet stays false).
- No paid features or In-App Purchase (Premium PR #67 stays parked).
- Not changing the logo, the brand or the existing flows beyond what review needs.
- No claim that the app was tested on an iPhone: that needs the account.

## Approaches considered (login, guideline 4.8)
1. **Add Sign in with Apple on iPhone (chosen).** Native Apple sheet, Supabase
   `signInWithIdToken`. Satisfies 4.8 outright. Needs the Apple provider enabled
   in Supabase (client ID `com.nearry.app`, no secret for native).
2. Rely on the 6-digit email code as the "equivalent" option and argue it in
   review notes. Email code does not let people hide their email, so it does not
   meet 4.8's listed features; likely rejection.
3. Remove Google sign-in on iPhone. Loses a sign-in path users already have on
   Android; rejected.

## Design
- **Sign in with Apple:** black Apple button above Google on iPhone only.
  Same account-type handling as Google. Apple's name (first sign-in only) is
  saved to user metadata. On account deletion for Apple-linked accounts the app
  asks Apple to confirm, then a server function revokes the Apple token
  (guideline 5.1.1(v)); without the Apple key secrets it skips revocation and
  deletion still proceeds.
- **iPhone settings:** specific location / camera / photo purpose strings; drop
  the unused "Always" location strings and Face ID string; declare no
  non-exempt encryption; app privacy manifest with required-reason APIs and
  no tracking.
- **Permission pre-prompts:** custom buttons say "Continue", not "Allow"
  (Apple rejects custom "Allow" buttons before the system prompt).
- **Objectionable content filter (1.2):** server-side list of blocked terms
  (slurs, hate, explicit sexual terms, common Hindi/Malayalam abuse) in a
  table admins can extend. Saving a post, offer, profile name/bio, business
  name, venue name, plan group name, join note or chat message containing one
  fails with "Please remove offensive words." Matching is whole-word after
  lower-casing and common character swaps.
- **Checklist doc:** `docs/app-store-release.md` — account steps, Supabase
  Apple provider, EAS build/submit, review notes and test accounts, privacy
  labels, age rating (18+), screenshots, Apple key secrets.

## Left to the builder
Exact blocked-term list, file layout, copy wording within the rules above.
