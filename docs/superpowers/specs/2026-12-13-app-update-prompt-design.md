# Update prompt

**Why:** people on old versions never learn there is an update.

**Approach (chosen by Sree, option 3):** Google Play in-app updates (flexible)
for everyday releases, plus a server minimum-version switch to force updates
in an emergency. Alternatives considered: a custom "new version" dialog that
compares against a version stored in Supabase (has to be updated by hand every
release), and Play in-app updates alone (no way to force a broken build off).

**Design**
- `app_release_config` (android, ios): `min_version_code`, `message`.
  Readable via `get_app_release_config(platform)` by anyone, including
  signed-out users; nobody can change it from the app.
- On launch and when the app comes back to the foreground (at most hourly):
  if the build number is below the minimum, show a blocking update screen;
  otherwise ask Google Play whether an update exists and, at most every
  3 days, show Play's flexible update prompt.
- Failures never block anyone. Web and development builds skip all of it.
