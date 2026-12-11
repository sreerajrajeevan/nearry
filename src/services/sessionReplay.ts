import * as Clarity from "@microsoft/react-native-clarity";
import { NativeModules, Platform } from "react-native";
import { replayStep } from "../utils/sessionReplayPolicy";

const projectId = process.env.EXPO_PUBLIC_CLARITY_PROJECT_ID?.trim();

/**
 * Microsoft Clarity session recordings and heatmaps, to see where people get
 * stuck. Runs only in phone builds given a Clarity project ID (never in Expo
 * Go, which lacks the native module, or on web). Sessions are anonymous: no
 * user ID, email or account details are sent.
 */
export const sessionReplayEnabled =
  !!projectId && Platform.OS !== "web" && !!NativeModules.Clarity;

let started = false;
let paused = false;

export function initSessionReplay() {
  if (!sessionReplayEnabled || started) return;
  try {
    Clarity.initialize(projectId!, { logLevel: Clarity.LogLevel.None });
    started = true;
  } catch {
    // Recording is optional; never let it break start-up.
  }
}

/** Call with the visible route name whenever navigation changes. */
export function trackReplayScreen(name: string | undefined) {
  if (!started) return;
  const step = replayStep(name, paused);
  // Pause before anything private is drawn; name the next screen before
  // resuming so the new page starts under the right name.
  if (step.pause === true) {
    paused = true;
    void Clarity.pause().catch(() => {});
  }
  if (step.screen)
    void Clarity.setCurrentScreenName(step.screen).catch(() => {});
  if (step.pause === false) {
    paused = false;
    void Clarity.resume().catch(() => {});
  }
}
