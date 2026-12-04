# Building the Play release on GitHub

The **Play release (signed AAB)** workflow builds the Google Play app bundle on GitHub Actions, without EAS. It signs the bundle with your Play upload key, which is stored as repository secrets. It can also upload the bundle to Play as a **draft**. A draft reaches no one until you review it and roll it out in Play Console.

The Theyyam Calendar app is built the same way. EAS (`eas.json`) still works if you ever need it.

## 1. Find your current upload key

Play only accepts bundles signed with the upload key it already knows, so you need that exact key.

1. Open **Play Console → Nearry → Test and release → App integrity → App signing**. Note the **Upload key certificate** SHA-1.
2. Get the keystore that matches it:
   - **Built with EAS-managed credentials (the `production` profile):** run `npx eas-cli credentials --platform android` and choose `com.nearry.app` → production → **Keystore → Download existing keystore**. It saves a `.jks` file and prints the key alias and both passwords.
   - **Built with the `play-test` profile:** that profile uses local credentials. The keystore is the file named in `credentials.json` on the computer that ran the build.
3. Never commit the keystore, and keep a backup somewhere safe.

If the key is lost, request an upload key reset in the same Play Console page. Don't generate a new key and upload with it.

## 2. Add the repository secrets

Go to **GitHub → nearry → Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret | Value |
| --- | --- |
| `NEARRY_UPLOAD_KEYSTORE_BASE64` | The keystore as base64: `base64 -w0 upload.jks` on Linux, `base64 -i upload.jks` on Mac |
| `NEARRY_UPLOAD_KEYSTORE_PASSWORD` | Keystore password |
| `NEARRY_UPLOAD_KEY_ALIAS` | Key alias |
| `NEARRY_UPLOAD_KEY_PASSWORD` | Key password |

The workflow also uses the secrets and variables the debug APK build already has: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` and `GOOGLE_SERVICES_JSON`, plus `EXPO_PUBLIC_EAS_PROJECT_ID`, `EXPO_PUBLIC_LEGAL_OWNER` and `EXPO_PUBLIC_SUPPORT_EMAIL`. For a production upload, also set the variable `EXPO_PUBLIC_SENTRY_DSN`. `SENTRY_AUTH_TOKEN` is optional; with it, crash reports show readable code.

## 3. Optional: upload to Play automatically

Without this step, the workflow only builds the AAB. You download it from the run and upload it in Play Console yourself.

1. In **Google Cloud Console**, pick or create a project and enable the **Google Play Android Developer API**.
2. Create a **service account**. Under **Keys → Add key → JSON**, download the key file.
3. In **Play Console → Users and permissions**, invite the service account's email. Give it access to Nearry with **Release to testing tracks** and, if you want, **Release to production**.
4. Add the whole JSON file's contents as the repository secret `PLAY_SERVICE_ACCOUNT_JSON`.

## 4. Run it

1. Go to **GitHub → Actions → Play release (signed AAB) → Run workflow**.
2. Fill in the two options:
   - **version_code:** one higher than the latest build in **Play Console → App bundle explorer**. Play rejects a number it has already seen.
   - **track:** `none` (only build), `internal`, `alpha` (closed testing) or `production`.
3. The run shows the upload key's fingerprints. Check that they match step 1.
4. The signed AAB is attached to the run as `nearry-aab-<version code>`. If you picked a track, the release is waiting as a draft in Play Console. Add release notes there and roll it out.

Production runs also apply the stricter public-release checks: share link and Sentry DSN must be set, and email codes can't be on without a verified sender.
