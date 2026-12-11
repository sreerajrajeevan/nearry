/**
 * Which screens Microsoft Clarity may record. Clarity's React Native SDK has
 * no per-view masking, so recording is paused for whole screens that show
 * private messages, sign-in details, face or business documents, or reports.
 * Everything else is recorded with Clarity's dashboard masking on top.
 */
export const PRIVATE_SCREENS: ReadonlySet<string> = new Set([
  // Email, codes and the reviewer password.
  "PersonalAuth",
  "BusinessAuth",
  // Private messages and plan group chats.
  "Messages",
  "Conversation",
  "PlanGroup",
  // Face photos and business documents.
  "SelfieVerification",
  "BusinessVerification",
  // Profile details being edited.
  "EditProfile",
  "EditBusinessProfile",
  // Safety: reports, blocks, account deletion.
  "Report",
  "MyReports",
  "BlockedUsers",
  "DeleteAccount",
]);

export type ReplayStep = {
  /** The screen name to report, or null to leave it unchanged. */
  screen: string | null;
  /** Pause or resume recording, or null to leave it as it is. */
  pause: boolean | null;
};

/**
 * Works out what to tell Clarity when the visible screen changes.
 * `paused` is whether recording is paused right now.
 */
export function replayStep(
  screen: string | undefined,
  paused: boolean,
): ReplayStep {
  if (!screen) return { screen: null, pause: null };
  const hide = PRIVATE_SCREENS.has(screen);
  return {
    // A private screen keeps the previous name, so its name never shows.
    screen: hide ? null : screen,
    pause: hide === paused ? null : hide,
  };
}
