import { useEffect } from "react";
import { AppState } from "react-native";
import { maybeAskForReview } from "../services/reviewPrompt";
import { useAuth } from "../store/AuthContext";

/**
 * Once a session, a little after a ready personal account opens the app (or
 * comes back to it), check whether it's a good time to ask for a rating.
 */
export function useReviewPrompt() {
  const { profile, demoMode } = useAuth();
  const ready =
    !demoMode &&
    !!profile &&
    profile.accountType === "personal" &&
    profile.onboardingCompleted &&
    !profile.suspendedAt &&
    !profile.deletionRequestedAt;
  const id = ready ? profile.id : null;
  const createdAt = ready ? profile.createdAt : null;
  useEffect(() => {
    if (!id || !createdAt) return;
    let asked = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (asked) return;
      clearTimeout(timer);
      // Let the screen settle first; never interrupt the first seconds.
      timer = setTimeout(() => {
        asked = true;
        void maybeAskForReview({ id, createdAt });
      }, 8000);
    };
    schedule();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") schedule();
      else clearTimeout(timer);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [id, createdAt]);
}
