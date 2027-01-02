import { Cursor, Page } from "../utils/pagination";
import { assertLive } from "./demoGuard";
import { demoUserBlocked, conversationSafety } from "./safety";
import {
  getSupabase,
  isSupabaseConfigured,
  isDemoMode,
  isBusinessDemo,
} from "./supabase";
import { notifyUnreadChanged } from "./unreadEvents";
import { multiplexSubscribe } from "./realtime";
import {
  DEMO_BUSINESS_ID,
  businessDemoConversations,
  mockBookings,
  mockConversations,
  mockMessages,
} from "../data/mock";
import {
  ChatMessage,
  Conversation,
  DbMessage,
  toChatMessage,
  toConversation,
} from "./mappers";

// Demo clear boundaries mirror the server-owned inbox state.
const demoClears = new Map<string, Set<string>>();

const useMock = () => {
  if (isDemoMode()) return true;
  if (!isSupabaseConfigured)
    throw new Error("Backend not configured. Choose demo mode to preview.");
  return false;
};

export function validateMessageBody(body: string): string | null {
  const t = body.trim();
  if (t.length === 0) return "Write something first.";
  if (t.length > 2000) return "Keep it under 2000 characters.";
  return null;
}

/**
 * Open (or fetch) the 1:1 conversation with another user, scoped to a post
 * (author <-> approved participant) or a booking (customer <-> business).
 * The server enforces the authorization.
 */
export async function getOrCreateConversation(
  otherUserId: string,
  ctx: { postId: string } | { bookingId: string },
): Promise<string> {
  if (useMock()) {
    if (demoUserBlocked(otherUserId))
      throw new Error("This person is blocked.");
    const existing = mockConversations.find(
      (c) =>
        c.otherUserId === otherUserId &&
        ("postId" in ctx
          ? c.postId === ctx.postId
          : c.bookingId === ctx.bookingId),
    );
    if (existing) return existing.id;
    const created: Conversation = {
      id: `mock-conv-${Date.now()}`,
      otherUserId,
      otherName: "Demo User",
      ...ctx,
      contextTitle: "Demo chat",
      unreadCount: 0,
    };
    mockConversations.unshift(created);
    return created.id;
  }
  const supabase = getSupabase()!;
  const { data, error } = await supabase.rpc("get_or_create_conversation", {
    p_other_user: otherUserId,
    p_post_id: "postId" in ctx ? ctx.postId : null,
    p_booking_id: "bookingId" in ctx ? ctx.bookingId : null,
  });
  if (error) throw new Error(friendlyChatError(error.message));
  return data as string;
}

/** Chat list with last message + unread counts, newest first. */
export async function listConversations(): Promise<Conversation[]> {
  // Return snapshots, as the live RPC does, so read/sent mutations refresh lists.
  if (useMock())
    return (
      isBusinessDemo()
        ? businessDemoConversations(mockConversations, mockBookings)
        : mockConversations
    )
      .filter(
        (c) =>
          !demoUserBlocked(c.otherUserId) &&
          (!demoClears.has(c.id) ||
            mockMessages.some(
              (m) =>
                m.conversationId === c.id && !demoClears.get(c.id)!.has(m.id),
            )),
      )
      .map((conversation) => ({ ...conversation }));
  const supabase = getSupabase()!;
  const { data, error } = await supabase.rpc("list_my_conversations");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map(toConversation);
}

/** Clear only the signed-in member's history and inbox, never the other person's. */
export async function deleteConversation(
  conversationId: string,
): Promise<void> {
  assertLive("delete chats");
  if (useMock()) {
    const conversation = mockConversations.find((c) => c.id === conversationId);
    if (!conversation) throw new Error("Conversation not found.");
    demoClears.set(
      conversationId,
      new Set(
        mockMessages
          .filter((m) => m.conversationId === conversationId)
          .map((m) => m.id),
      ),
    );
    conversation.unreadCount = 0;
    conversation.lastBody = undefined;
    conversation.lastAt = undefined;
  } else {
    const { error } = await getSupabase()!.rpc("delete_my_conversation", {
      p_conversation_id: conversationId,
    });
    if (error) throw new Error(error.message);
  }
  notifyUnreadChanged();
}

/** Total unread messages across conversations (for badges). */
export async function unreadMessageCount(): Promise<number> {
  const list = await listConversations();
  return list.reduce((sum, c) => sum + c.unreadCount, 0);
}

export async function listMessages(
  conversationId: string,
  myId: string,
): Promise<ChatMessage[]> {
  if (useMock()) {
    return mockMessages
      .filter(
        (m) =>
          m.conversationId === conversationId &&
          !demoClears.get(conversationId)?.has(m.id),
      )
      .map((m) => ({
        ...m,
        mine:
          m.senderId === myId ||
          (isBusinessDemo() && m.senderId === DEMO_BUSINESS_ID),
      }));
  }
  const supabase = getSupabase()!;
  const { data, error } = await supabase
    .from("messages")
    .select("*, sender:profiles!messages_sender_id_fkey(display_name)")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as DbMessage[])
    .reverse()
    .map((m) => toChatMessage(m, myId));
}

export type MessagePage = Page<ChatMessage> & { clearedAt: string | null };
export async function listMessagesPage(
  conversationId: string,
  myId: string,
  cursor: Cursor | null = null,
): Promise<MessagePage> {
  if (useMock()) {
    const all = (await listMessages(conversationId, myId)).sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    );
    const start = cursor ? all.findIndex((m) => m.id === cursor.id) + 1 : 0,
      rows = all.slice(start, start + 60),
      last = rows.at(-1);
    return {
      items: rows.reverse(),
      cursor:
        start + rows.length < all.length && last
          ? { at: last.createdAt, id: last.id }
          : null,
      clearedAt:
        [...(demoClears.get(conversationId) ?? [])].sort().join(",") || null,
    };
  }
  const db = getSupabase()!;
  let req = db
    .from("messages")
    .select("*, sender:profiles!messages_sender_id_fkey(display_name)")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(61);
  if (cursor) {
    if (
      !/^[0-9a-f-]{36}$/i.test(cursor.id) ||
      !Number.isFinite(Date.parse(cursor.at))
    )
      throw new Error("Please reopen this chat.");
    req = req.or(
      `created_at.lt.${cursor.at},and(created_at.eq.${cursor.at},id.lt.${cursor.id})`,
    );
  }
  const [{ data, error }, clear] = await Promise.all([
    req,
    db
      .from("conversation_clears")
      .select("cleared_at")
      .eq("conversation_id", conversationId)
      .eq("user_id", myId)
      .maybeSingle(),
  ]);
  if (error || clear.error)
    throw new Error("Could not load messages. Please retry.");
  const clearedAt = clear.data?.cleared_at ?? null;
  const rows = ((data ?? []) as DbMessage[])
      .filter((m) => !clearedAt || m.created_at > clearedAt)
      .slice(0, 60),
    last = rows.at(-1);
  return {
    items: rows.reverse().map((m) => toChatMessage(m, myId)),
    cursor:
      (data?.length ?? 0) > 60 && last
        ? { at: last.created_at, id: last.id }
        : null,
    clearedAt,
  };
}
const demoRetries = new Map<string, ChatMessage>();

/** Send a message; the server queues its notification and push delivery. */
export async function sendMessage(
  conversationId: string,
  myId: string,
  body: string,
  clientKey?: string,
): Promise<ChatMessage> {
  assertLive("send messages");
  const err = validateMessageBody(body);
  if (err) throw new Error(err);
  const text = body.trim();
  if (useMock()) {
    const previous = clientKey
      ? demoRetries.get(conversationId + ":" + myId + ":" + clientKey)
      : undefined;
    if (previous) {
      if (previous.body !== text)
        throw new Error("Retry must use the same message.");
      return previous;
    }
    if (!(await conversationSafety(conversationId))?.canMessage)
      throw new Error("Messaging is unavailable.");
    const msg: ChatMessage = {
      id: `mock-msg-${Date.now()}`,
      conversationId,
      senderId: myId,
      senderName: "You",
      body: text,
      createdAt: new Date().toISOString(),
      mine: true,
    };
    mockMessages.push(msg);
    if (clientKey)
      demoRetries.set(conversationId + ":" + myId + ":" + clientKey, msg);
    const conv = mockConversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.lastBody = text;
      conv.lastAt = msg.createdAt;
    }
    notifyUnreadChanged();
    return msg;
  }
  const supabase = getSupabase()!;
  if (!clientKey) throw new Error("Please retry sending from the chat.");
  const { data, error } = await supabase.rpc("send_direct_message", {
    p_conversation: conversationId,
    p_body: text,
    p_client_key: clientKey,
  });
  if (error) throw new Error(error.message);
  const msg = toChatMessage(data as DbMessage, myId);
  return msg;
}

export async function markConversationRead(
  conversationId: string,
  lastMessageId?: string,
): Promise<void> {
  if (useMock()) {
    const conv = mockConversations.find((c) => c.id === conversationId);
    if (conv) conv.unreadCount = 0;
    notifyUnreadChanged();
    return;
  }
  if (!lastMessageId) return;
  const supabase = getSupabase()!;
  const { error } = await supabase.rpc("mark_conversation_read", {
    p_conversation_id: conversationId,
    p_last_message_id: lastMessageId,
  });
  if (error) throw new Error(error.message);
  notifyUnreadChanged();
}

/** Realtime subscription for new messages in a conversation. */
export function subscribeToConversation(
  conversationId: string,
  onChange: () => void,
): () => void {
  if (useMock()) return () => {};
  return multiplexSubscribe(
    `conv-${conversationId}`,
    (ch, fire) =>
      ch.on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        () => fire(),
      ),
    onChange,
  );
}

function friendlyChatError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("not allowed"))
    return "You can only chat once a request is approved or a booking exists.";
  if (m.includes("yourself")) return "You can't chat with yourself.";
  return message;
}
