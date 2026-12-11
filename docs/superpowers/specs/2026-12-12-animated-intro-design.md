# Animated intro slides — design (approved 2026-12-12)

**Why:** the three intro slides shown after choosing Personal or Business use
static AI-generated photos. Sree wants simple animated items instead, to make
a better first impression. Approved from a clickable preview.

**Goals**
- Replace the photo in each Introduction slide with 3–5 simple round icon
  badges / chips in Nearry colours (white or amber `#F59E0B` on the existing
  dark card).
- Badges pop in one after another (~0.15 s apart, ~0.45 s each with a slight
  overshoot), then bob gently (±6 px, ~3 s loop). The card's rings pulse slowly.
- Separate scenes for Personal and Business (6 total).
- Reduce motion on: badges appear without animation.

**Non-goals:** characters, stories, Lottie, new libraries, logo changes,
copy changes, the Welcome screen's compact hero.

**Approach (chosen):** React Native's built-in `Animated` API with existing
Feather icons — no new native dependencies. (Rejected: Reanimated — extra
native library for simple motion; Lottie — needs designed animation files.)

**Scenes** (Feather icons)

| Slide | Personal | Business |
|---|---|---|
| 1 | map-pin (large, amber) with dribbble, coffee, music, compass | briefcase (large, amber) with three user badges |
| 2 | two initials avatars, "Request to join" chip, check (amber) | heart, star, "New visitor" chip |
| 3 | "-20%" amber chip, coffee, activity, shopping-bag | "-15% today" amber chip, gift, clock |

**Left to the builder:** exact positions, sizes and easing, matching the preview.
