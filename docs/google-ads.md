# Google ads (AdMob)

Nearry can show one Google native ad, dressed like a plan card and marked
**Ad**, after every 7th plan in **Nearby** and every 7th offer in **All
offers**. Business accounts never see ads, and there are no ads in chats, while
posting or during sign-up. Ads are **off** until an owner turns them on.

## One-time setup

1. Create an AdMob account at admob.google.com and add the Nearry Android app
   (link it to the Play Store listing `com.nearry.app`).
2. Copy the **App ID** (`ca-app-pub-…~…`). In GitHub → Settings → Secrets and
   variables → Actions → **Variables**, add `ADMOB_ANDROID_APP_ID` with it. The
   App ID is built into the app, so this takes effect from the next Play
   release. Until then the build uses Google's sample ID and can only show
   test ads.
3. In AdMob, create an ad unit of type **Native advanced** and copy its **ad unit
   ID** (`ca-app-pub-…/…`).
4. In AdMob → Privacy & messaging, create a **European regulations (GDPR)**
   consent message for the app and publish it. Nearry shows it automatically to
   people in the EEA/UK before any ad loads.
5. In Play Console: App content → Ads: **Yes**; Advertising ID: declare it is
   used for advertising; update Data safety (see play-data-safety.md).
6. Add `app-ads.txt` to getnearry.com if AdMob asks for it.

## Turning ads on or off

Admin console → **Ads** (owners only): paste the native ad unit ID and press
**Turn ads on**. Phones pick the change up within about an hour, no release
needed. **Turn ads off** stops new ad cards the same way. Every change is in
Decision history.

## How it behaves

- Nothing ad-related runs while ads are off: the SDK isn't started and no
  consent form is shown.
- When ads are on, the app asks Google's consent form where required, then
  loads ads. If an ad doesn't load, no card is shown.
- Development builds always request Google's test ads.
- People in consent regions can change their choice under Safety & privacy →
  Ad privacy choices.
