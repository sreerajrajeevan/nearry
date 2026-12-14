# Shared links that land on the plan, and a Play rating prompt

**Why:** shared plan links should bring in new users, and Play Store ratings
help discovery. Sree picked these from the "what's missing" list (items 4 and
5); spare-tickets trust features (item 3) were left out.

**Shared links**
- getnearry.com/open.html: Open Graph title, description and a 1200×630 card
  image built from the existing app icon and wordmark (logo unchanged).
- Play links on that page carry an install referrer; the app reads it once per
  install (Android), turns it back into the plan link and uses the existing
  deferred-link flow, so the plan opens after sign-up.
- Not done: per-plan photo in the preview (needs a server-side page).

**Rating prompt**
- Google Play's in-app review card via `expo-store-review`.
- Personal, onboarded accounts at least 3 days old that have at least one
  approved join (they joined a plan, or someone joined theirs).
- At most once every 90 days per account on the phone; checked 8 seconds after
  opening or returning to the app, once per session. Play may still not show it.
