import { listPlanGroups } from "./planGroups";
import { requireSupabase, isDemoMode, isBusinessDemo } from "./supabase";
import {
  businessDemoConversations,
  mockBookings,
  mockConversations,
  mockNotifications,
} from "../data/mock";

export type UnreadCounts = {
  warning?: { id: string; message: string };
  messages: number;
  notifications: number;
  activity: number;
};
export async function getUnreadCounts(myId?: string): Promise<UnreadCounts> {
  if (isDemoMode()) {
    // The business demo has only its booking chats and no plan groups.
    const business = isBusinessDemo();
    const groups = myId && !business ? await listPlanGroups(myId) : [];
    const chats = business
      ? businessDemoConversations(mockConversations, mockBookings)
      : mockConversations;
    const messages =
      chats.filter((c) => c.unreadCount > 0).length +
      groups.filter((g) => g.unreadCount).length;
    const unread = mockNotifications.filter((n) => !n.read);
    return {
      messages,
      notifications: unread.length,
      activity: messages + unread.filter((n) => n.kind !== "message").length,
    };
  }
  const { data, error } = await requireSupabase().rpc(
    myId ? "unread_with_warning" : "unread_counts",
  );
  if (error) throw new Error(error.message);
  const messages = Number(data.messages),
    notifications = Number(data.notifications);
  return {
    messages,
    notifications,
    activity: messages + Number(data.other_notifications),
    ...(myId &&
    data.warning?.userId === myId &&
    typeof data.warning.id === "string" &&
    typeof data.warning.message === "string"
      ? { warning: { id: data.warning.id, message: data.warning.message } }
      : {}),
  };
}
