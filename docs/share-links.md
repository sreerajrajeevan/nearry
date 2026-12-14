# Shared plan links

Sharing a plan sends its title, time, place and a link.

- **Without setup**, the link is the Play Store listing
  (`https://play.google.com/store/apps/details?id=com.nearry.app`). It works
  for people who can see the listing: testers during closed testing, everyone
  once it's public.
- **With setup**, the link opens that exact plan in the app, and sends people
  without the app to the Play Store.

## Hosting

Builds default to `https://getnearry.com/open.html` (in `eas.json` and both
GitHub build workflows). The site is served by GitHub Pages from the
`gh-pages` branch, with `CNAME` set to `getnearry.com`, and DNS in Cloudflare:

- `getnearry.com` CNAME `sreerajrajeevan.github.io` (DNS only)
- `www` CNAME `sreerajrajeevan.github.io` (DNS only)

The branch holds `open.html` plus the public policy pages from
`npm run legal:export` (`index`, `privacy`, `terms`, `delete-account`,
`child-safety`). Older links to `sreerajrajeevan.github.io/nearry/…` are
redirected by GitHub Pages, so links in already-installed builds keep working.

Shared plans link to `…/open.html?plan=<id>`, and a venue's QR card links to
`…/open.html?newplan=<venue id>`. To host the page elsewhere, set the GitHub
Actions variable (and EAS environment variable) `EXPO_PUBLIC_SHARE_URL`.

## New-plan links

`?newplan=<venue id>` (printed as a QR by venues) opens "Short of players?":
on Android it opens Nearry straight on a new plan at that venue
(`nearry://new-plan?venue=<id>`) with "Players needed now" switched on, or the
Play Store if Nearry isn't installed.

Tapping the link on Android opens Nearry on the plan (`nearry://plan/<id>`,
already registered by the app's `nearry` scheme). If Nearry isn't installed,
the page falls back to the Play Store.

Later, with your own domain, Android App Links can make the https link open
the app directly, without the page.

## Link previews and new installs

- `open.html` (getnearry.com) carries Open Graph tags and `og-plan.png`, so
  WhatsApp, Instagram and other apps show a Nearry card ("Join this plan on
  Nearry") for a shared link. The plan's own photo would need a server-side
  page (for example a Cloudflare Worker on getnearry.com); not done yet.
- The page's Google Play links add an install referrer
  (`nearry_plan=<id>` or `nearry_newplan=<venue id>`). On the first launch
  after installing from such a link, the Android app reads it once
  (`src/services/installReferrer.ts`) and opens the shared plan (or the new-plan
  screen) after sign-up, the same way a tapped link would.
