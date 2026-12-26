import type { AccountType } from "../navigation/types";
import type { AppNotification } from "./mappers";
import { notificationTarget } from "../utils/notificationTarget";
import { Alert } from "./appAlert";

/** Opens the authenticated notification's full rejection message before its plan. */
export function openAppNotification(
  notice: AppNotification,
  role: AccountType,
  navigate: (screen: string, params?: Record<string, unknown>) => void,
) {
  const target = notificationTarget(notice, role);
  const openTarget = () => navigate(target.screen, target.params);

  if (role === "personal" && notice.kind === "request_declined") {
    Alert.alert(
      "Request declined",
      notice.body.trim() ||
        "The host declined your request without adding a reason.",
      [
        { text: "Close", style: "cancel" },
        ...(notice.refId ? [{ text: "View plan", onPress: openTarget }] : []),
      ],
    );
    return;
  }

  openTarget();
}
