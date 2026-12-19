# App Store Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove every known App Review rejection risk from Nearry before the first iOS submission.

**Architecture:** Config-level fixes in `app.json`; Sign in with Apple via `expo-apple-authentication` + Supabase `signInWithIdToken`; a server-side blocked-terms filter enforced by triggers; an Edge Function that revokes Apple tokens on account deletion; a submission checklist doc.

**Tech Stack:** Expo SDK 54, React Native 0.81, Supabase (Postgres triggers, Deno Edge Functions), tsx/node:test + PGlite.

**Spec:** `docs/superpowers/specs/2026-12-12-app-store-readiness-design.md`

## Global Constraints

- Android behaviour unchanged; Apple button renders only when `Platform.OS === "ios"` and Apple auth is available.
- Bundle ID / Apple client ID: `com.nearry.app`.
- Filter error text, exactly: `Please remove offensive words.`
- Custom pre-permission buttons never say "Allow"; they say `Continue`.
- No secrets in the app; Apple key material only as Edge Function secrets `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`.
- Every migration change → `npm run sql:generate`; CI runs `sql:check`, typecheck, prettier, tests.
- Logo unchanged.

## Review Focus

1. Ordinary words containing a blocked term as a substring (e.g. "Scunthorpe", "class") must save — whole-word match only.
2. Leetspeak/case variants ("N1GGER", "Bh0sdike") must be rejected.
3. Editing a post's other columns (status, photo) must not fail because of an old title.
4. Apple sign-in cancelled → no error banner, choice cleared like Google.
5. Account deletion with Apple secrets missing → revoke skipped, deletion still proceeds.

---

### Task 1: iPhone settings and pre-prompt wording

**Files:** Modify `app.json`, `src/components/NotificationPrompt.tsx`, `src/screens/business/ScanPassScreen.tsx`. Test: `tests/iosConfig.test.ts`.

- [ ] Step 1: Write `tests/iosConfig.test.ts` that loads `app.json` and asserts:
  - `ios.config.usesNonExemptEncryption === false`
  - `ios.usesAppleSignIn === true` and plugins include `"expo-apple-authentication"`
  - expo-location plugin options: `locationAlwaysAndWhenInUsePermission === false`, `locationAlwaysPermission === false`, `isIosBackgroundLocationEnabled === false`, `locationWhenInUsePermission` contains "nearby"
  - expo-secure-store plugin `faceIDPermission === false`
  - expo-image-picker `cameraPermission` === expo-camera `cameraPermission`, and it mentions both "selfie" and "pass"
  - `ios.privacyManifests.NSPrivacyAccessedAPITypes` covers `NSPrivacyAccessedAPICategoryUserDefaults` (CA92.1), `FileTimestamp` (C617.1), `SystemBootTime` (35F9.1), `DiskSpace` (E174.1); `NSPrivacyTracking === false`
  - no `src/**/*.tsx` contains `title="Allow`
- [ ] Step 2: Run `npx tsx --test tests/iosConfig.test.ts` → FAIL.
- [ ] Step 3: Edit `app.json` and the two buttons (`Continue`).
- [ ] Step 4: Test passes; run `npx expo prebuild -p ios --no-install` in a temp copy and confirm Info.plist has no Face ID/Always keys and the new strings.
- [ ] Step 5: Commit.

### Task 2: Blocked-terms filter

**Files:** Create `supabase/migrations/00072_blocked_terms.sql`; regenerate `supabase/run-all.sql`; Test: `tests/database.test.ts`.

**Interfaces — Produces:** table `blocked_terms(term text primary key)` (RLS on, no policies); `filter_text(p text) returns text` (lower, translate `0134578@$`→`oieastbas`, non-alphanumerics → space); `has_blocked_term(p text) returns boolean`; trigger function `reject_blocked_terms()` taking column names as `TG_ARGV`, reading `to_jsonb(new)->>col`, raising `Please remove offensive words.`; triggers `before insert or update of <cols>` on: posts(title, description, venue_name), offers(title, description), profiles(display_name, bio, business_name), venues(name), plan_groups(name), join_requests(note), messages(body), plan_group_messages(body). Execute on the trigger function revoked from public/anon/authenticated; `has_blocked_term` callable by authenticated.

- [ ] Step 1: Database test "content filter: offensive words are refused everywhere, ordinary words still save": a post titled `Bh0sdike game` fails with `Please remove offensive words.`; `Scunthorpe class meetup` saves; a profile bio and a chat message with a blocked term fail; updating an existing post's status succeeds when its title was inserted before the term was added to `blocked_terms`.
- [ ] Step 2: Run → FAIL.
- [ ] Step 3: Write migration with seed list (English slurs, explicit terms, common Hindi/Malayalam abuse; no ambiguous names or food words); `npm run sql:generate`.
- [ ] Step 4: `npm test` passes (including "trigger functions cannot be called through the API").
- [ ] Step 5: Commit.

### Task 3: Sign in with Apple

**Files:** Create `src/utils/appleSignIn.ts`, `src/services/appleAuth.ts`, `supabase/functions/_shared/appleRevoke.ts`, `supabase/functions/revoke-apple/index.ts`. Modify `package.json` (expo-apple-authentication via `npx expo install`), `src/services/accountChoice.ts` (flow adds `"apple"`), `src/store/AuthContext.tsx` (`signInApple`), `src/screens/auth/AuthScreen.tsx`, `src/screens/auth/AuthPresentation.tsx`, `src/services/safety.ts`, `src/screens/settings/SafetyScreens.tsx`, `supabase/functions/README.md`. Test: `tests/appleSignIn.test.ts`.

**Interfaces — Produces:**
- `appleDisplayName(name: { givenName?: string | null; familyName?: string | null } | null | undefined): string | null` — trimmed "Given Family", null when empty.
- `isAppleCancel(e: unknown): boolean` — true for `code === "ERR_REQUEST_CANCELED"` (also `ERR_CANCELED`).
- `appleSignInAvailable(): Promise<boolean>`; `signInWithApple(role: AccountType): Promise<string>` (user id; throws `"Apple sign-in was cancelled."` on cancel); `appleRevokeCode(): Promise<string>` (fresh authorization code); `usesAppleSignIn(): Promise<boolean>` (session user has an `apple` identity).
- `appleClientSecret(env: AppleEnv, nowSeconds: number): Promise<string>` — ES256 JWT, header `{alg:"ES256",kid}`, claims `{iss: teamId, iat, exp: iat+300, aud:"https://appleid.apple.com", sub: "com.nearry.app"}`; `revokeAppleCode(code, env, fetchFn): Promise<"revoked"|"skipped">`.
- `requestAccountDeletion(confirmation: string, appleCode?: string)` calls function `revoke-apple` (best effort) before the RPC.

- [ ] Step 1: Tests: `appleDisplayName` cases; `isAppleCancel`; `appleClientSecret` signature verifies with the generated public key and has the claims above; `revokeAppleCode` returns `"skipped"` with missing env and calls `/auth/token` then `/auth/revoke` with a fake fetch.
- [ ] Step 2: Run → FAIL.
- [ ] Step 3: Implement. Nonce: random 32 bytes hex, SHA-256 via `expo-crypto` → `nonce` to Apple, raw nonce to Supabase. After sign-in, save Apple's name to user metadata `full_name` when given. Button: `AppleAuthenticationButton` (SIGN_IN, BLACK, height 50, radius matching Google) above Google. Delete flow: if `usesAppleSignIn()` on iOS, get `appleRevokeCode()` first; cancel aborts with "Confirm with Apple to delete your account."
- [ ] Step 4: `npm test`, `npm run typecheck`.
- [ ] Step 5: Commit.

### Task 4: Submission checklist

**Files:** Create `docs/app-store-release.md`.

- [ ] Account & agreements, Supabase Apple provider, Apple key secrets + deploy `revoke-apple`, EAS iOS build/submit, App Store Connect listing, privacy labels, age rating 18+, review notes & reviewer accounts, screenshots (6.9" 1320×2868), first-test-build checks on a real iPhone.
- [ ] Commit.

### Task 5: Verify and open PR

- [ ] `npm test`, `npm run typecheck`, `npx prettier --check src tests`, `npm run sql:check`, iOS prebuild check, web export smoke test.
- [ ] Push `release/app-store`, open PR.
