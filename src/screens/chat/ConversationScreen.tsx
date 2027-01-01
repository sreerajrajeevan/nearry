import { unconfirmedMessages } from "../../utils/chatOutbox";
import { PAY_AFTER_TICKET } from "../../utils/tickets";
import { pickChatPhoto, sendDirectMedia } from "../../services/chatMedia";
import { Alert } from "../../services/appAlert";
import { useChatOutbox } from "../../hooks/useChatOutbox";
import { LoadingState } from "../../components/LoadingState";
import { ConversationActions } from "../../components/ConversationActions";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { conversationSafety, ConversationSafety } from "../../services/safety";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { ChatAvatar } from "../../components/ChatAvatar";
import { chatIdentity } from "../../utils/chatIdentity";
import { Icon } from "../../components/Icon";
import { colors, typography, spacing, weight } from "../../theme";
import { useAuth } from "../../store/AuthContext";
import {
  listMessagesPage,
  sendMessage,
  markConversationRead,
  subscribeToConversation,
} from "../../services/chat";
import { Cursor } from "../../utils/pagination";
import { subscribeToBookings } from "../../services/bookings";
import { setActiveChat } from "../../services/activeChat";
import { mergeMessages } from "../../utils/chatMessages";
import { buildTimeline, type TimelineItem } from "../../utils/chatTimeline";
import {
  ChatComposer,
  chatColors,
  DayChip,
  EventLine,
  MessageRow,
} from "../../components/chat/ChatParts";
import { ChatMessage } from "../../services/mappers";

type Props = {
  route: { params: { conversationId: string; title?: string } };
  navigation: {
    goBack: () => void;
    navigate: (
      screen: "Report",
      params: { target: import("../../services/safety").ReportTarget },
    ) => void;
  };
};

/** 1:1 conversation. Text-only, realtime, server-authorized membership. */
export function ConversationScreen({ route, navigation }: Props) {
  const { conversationId, title } = route.params;
  const { profile } = useAuth();
  const myId = profile?.id ?? "";
  const [peer, setPeer] = useState<ConversationSafety | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [olderCursor, setOlderCursor] = useState<Cursor | null>(null),
    [olderBusy, setOlderBusy] = useState(false),
    [olderError, setOlderError] = useState("");
  const clearBoundary = useRef<string | null>(null),
    messagesRef = useRef<ChatMessage[]>([]),
    olderLock = useRef(false);
  messagesRef.current = messages;
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const inputRef = useRef<TextInput | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const [keyboardOpen, setKeyboardOpen] = useState(Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardOpen(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardOpen(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const listRef = useRef<FlatList<TimelineItem<ChatMessage>> | null>(null);

  const focused = useRef(false);
  const generation = useRef(0);
  const visit = useRef(0);
  const room = useRef("");
  // Mark read only for a message newer than the last one marked: scrolling
  // used to send it for every change of the visible messages.
  const marked = useRef<{ room: string; at: string } | null>(null);
  const markRead = (message: {
    conversationId: string;
    id: string;
    createdAt: string;
  }) => {
    const last = marked.current;
    if (
      last &&
      last.room === message.conversationId &&
      message.createdAt <= last.at
    )
      return;
    marked.current = { room: message.conversationId, at: message.createdAt };
    void markConversationRead(message.conversationId, message.id).catch(() => {
      // Let the next look try again.
      if (marked.current?.at === message.createdAt) marked.current = last;
    });
  };
  room.current = `${conversationId}:${myId}`;
  const stickToBottom = useRef(true);
  const isForeground = () =>
    AppState.currentState !== "background" &&
    AppState.currentState !== "inactive";
  const load = useCallback(async () => {
    if (!isForeground()) return;
    const ticket = ++generation.current;
    try {
      const [msgs, safety] = await Promise.all([
        listMessagesPage(conversationId, myId),
        conversationSafety(conversationId),
      ]);
      if (!focused.current || ticket !== generation.current) return;
      setPeer(safety);
      const sameBoundary = clearBoundary.current === msgs.clearedAt;
      clearBoundary.current = msgs.clearedAt;
      setMessages((previous) =>
        sameBoundary ? mergeMessages(previous, msgs.items) : msgs.items,
      );
      setOlderCursor((old) =>
        sameBoundary && messagesRef.current.length > 60 ? old : msgs.cursor,
      );
      setState("ready");
    } catch {
      if (
        focused.current &&
        ticket === generation.current &&
        !messagesRef.current.length
      )
        setState("error");
    }
  }, [conversationId, myId]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      ++visit.current;
      setDraft("");
      clearBoundary.current = null;
      setOlderCursor(null);
      setOlderError("");
      const stopActive = setActiveChat(conversationId);
      setPeer(null);
      setActionsOpen(false);
      stickToBottom.current = true;
      setMessages([]);
      setState("loading");
      const unsubscribe = subscribeToConversation(
        conversationId,
        () => void load(),
      );
      const unsubscribeBookings = subscribeToBookings(() => void load());
      void load();
      const app = AppState.addEventListener("change", (state) => {
        if (state === "active") void load();
      });
      const timer = setInterval(() => void load(), 30_000);
      return () => {
        stopActive();
        app.remove();
        clearInterval(timer);
        focused.current = false;
        ++visit.current;
        ++generation.current;
        unsubscribe();
        unsubscribeBookings();
      };
    }, [conversationId, load]),
  );

  const outbox = useChatOutbox(`${conversationId}:${myId}`);
  const deliver = (id: string) => {
    if (!peer?.canMessage) return;
    const target = room.current;
    const targetVisit = visit.current;
    void outbox.deliver(id, async (body, key, media) => {
      const msg = media
        ? await sendDirectMedia(conversationId, myId, media, key)
        : await sendMessage(conversationId, myId, body, key);
      if (room.current !== target || visit.current !== targetVisit) return;
      ++generation.current;
      setMessages((prev) => mergeMessages(prev, [msg]));
      if (focused.current) markRead(msg);
    });
  };
  const onSend = () => {
    if (!peer?.canMessage) return;
    const id = outbox.enqueue(draftRef.current);
    if (!id) return;
    draftRef.current = "";
    setDraft("");
    stickToBottom.current = true;
    deliver(id);
  };

  const sendVoice = (uri: string, durationMs: number) => {
    if (!peer?.canMessage) return;
    const id = outbox.enqueue("", { kind: "voice", uri, durationMs });
    if (!id) return;
    stickToBottom.current = true;
    deliver(id);
  };
  const sendPhoto = (source: "camera" | "library") =>
    void pickChatPhoto(source)
      .then((media) => {
        if (!media || !peer?.canMessage) return;
        const id = outbox.enqueue("", media);
        if (!id) return;
        stickToBottom.current = true;
        deliver(id);
      })
      .catch((e) =>
        Alert.alert(
          "Photo",
          e instanceof Error ? e.message : "Couldn't add the photo.",
        ),
      );
  const attach = () =>
    Alert.alert(
      "Send a photo",
      "For example the ticket QR or a payment screenshot.",
      [
        { text: "Choose from gallery", onPress: () => sendPhoto("library") },
        { text: "Take a photo", onPress: () => sendPhoto("camera") },
        { text: "Cancel", style: "cancel" },
      ],
    );

  const loadOlder = async () => {
    if (!olderCursor || olderLock.current) return;
    olderLock.current = true;
    setOlderBusy(true);
    setOlderError("");
    const scope = room.current,
      visitId = visit.current,
      boundary = clearBoundary.current;
    try {
      const page = await listMessagesPage(conversationId, myId, olderCursor);
      if (
        room.current !== scope ||
        visit.current !== visitId ||
        !focused.current
      )
        return;
      if (page.clearedAt !== boundary) {
        void load();
        return;
      }
      stickToBottom.current = false;
      setMessages((previous) => mergeMessages(page.items, previous));
      setOlderCursor(page.cursor);
    } catch {
      if (room.current === scope && visit.current === visitId)
        setOlderError("Could not load older messages.");
    } finally {
      olderLock.current = false;
      if (room.current === scope && visit.current === visitId)
        setOlderBusy(false);
    }
  };
  const visibleRead = useRef(
    ({
      viewableItems,
    }: {
      viewableItems: Array<{
        item: TimelineItem<ChatMessage & { delivery?: "sending" | "failed" }>;
        isViewable: boolean;
      }>;
    }) => {
      const last = viewableItems
        .filter((i) => i.isViewable)
        .flatMap((i) =>
          i.item.type === "message" && !i.item.message.delivery
            ? [i.item.message]
            : [],
        )
        .at(-1);
      if (last && focused.current && isForeground()) markRead(last);
    },
  ).current;

  // Business chats: business name on top, the person running it underneath.
  const who = peer
    ? chatIdentity({
        name: peer.name,
        isBusiness: peer.isBusiness,
        businessName: peer.businessName,
        booking: peer.kind === "booking",
        ticket: peer.kind === "ticket",
        contextTitle: peer.contextTitle,
      })
    : {
        kind: "plan" as const,
        title: title ?? "Conversation",
        subtitle: "",
        tag: "",
      };

  return (
    // The keyboard owner fills the window, outside safe-area padding. Android
    // edge-to-edge does not resize this window; an undefined behavior covers the input.
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      <SafeAreaView style={styles.flex} edges={["top", "left", "right"]}>
        <View style={styles.heading}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={styles.iconButton}
          >
            <Icon name="arrow-left" size={22} color={colors.text} />
          </TouchableOpacity>
          <ChatAvatar name={who.title} kind={who.kind} size={40} />
          <View style={styles.headingText}>
            <Text style={styles.title} numberOfLines={1}>
              {who.title}
            </Text>
            {!!who.subtitle && (
              <Text style={styles.subtitle} numberOfLines={1}>
                {who.subtitle}
              </Text>
            )}
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Conversation options"
            onPress={() => {
              Keyboard.dismiss();
              setActionsOpen(true);
            }}
            style={styles.iconButton}
          >
            <Icon name="more-vertical" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>
        {peer && !peer.canMessage && (
          <Text style={styles.status}>
            Messaging is unavailable because an account is blocked or inactive.
            Manage your blocks in Safety & privacy.
          </Text>
        )}
        {peer?.kind === "ticket" && peer.canMessage && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`${PAY_AFTER_TICKET} Open the tickets`}
            disabled={!peer.ticketId}
            onPress={() =>
              peer.ticketId &&
              (navigation as any).navigate("TicketDetails", {
                ticketId: peer.ticketId,
              })
            }
            style={styles.ticketTip}
          >
            <Icon name="shield" size={15} color="#78350F" />
            <Text style={styles.ticketTipText}>{PAY_AFTER_TICKET}</Text>
          </TouchableOpacity>
        )}
        {peer?.bookingPass && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Show booking pass"
            style={styles.ticketTip}
            onPress={() => {
              Keyboard.dismiss();
              (navigation as any).navigate("BookingPass", peer.bookingPass);
            }}
          >
            <Icon name="calendar" size={16} color={colors.text} />
            <Text style={styles.ticketTipText}>
              {peer.bookingPass.checkedInAt
                ? "View booking pass · checked in"
                : "Booking confirmed · Show pass"}
            </Text>
          </TouchableOpacity>
        )}
        <View style={styles.transcript}>
          {state === "loading" ? (
            <LoadingState label="Loading messages…" layout="list" />
          ) : state === "error" ? (
            <View>
              <EmptyState
                title="Couldn’t load messages"
                hint="Check your connection and retry."
              />
              <Button title="Retry" onPress={() => void load()} />
            </View>
          ) : (
            <FlatList
              ref={listRef}
              style={styles.listView}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={
                Platform.OS === "ios" ? "interactive" : "on-drag"
              }
              onLayout={() => {
                if (stickToBottom.current)
                  listRef.current?.scrollToEnd({ animated: false });
              }}
              data={buildTimeline(
                [
                  ...messages,
                  ...unconfirmedMessages(outbox.pending, messages).map((m) => ({
                    ...m,
                    conversationId,
                    senderId: myId,
                    senderName: "You",
                    mine: true,
                  })),
                ],
                [],
                {
                  now: new Date(),
                  myId,
                },
              )}
              maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
              onViewableItemsChanged={visibleRead}
              viewabilityConfig={{
                itemVisiblePercentThreshold: 80,
                minimumViewTime: 500,
              }}
              ListHeaderComponent={
                <>
                  {!!olderError && (
                    <Text accessibilityRole="alert" style={styles.sendError}>
                      {olderError}
                    </Text>
                  )}
                  {olderCursor && (
                    <Button
                      title="Older messages"
                      variant="ghost"
                      loading={olderBusy}
                      onPress={() => void loadOlder()}
                    />
                  )}
                </>
              }
              keyExtractor={(item) => item.key}
              renderItem={({ item }) =>
                item.type === "day" ? (
                  <DayChip label={item.label} />
                ) : item.type === "event" ? (
                  <EventLine text={item.text} />
                ) : (
                  <MessageRow
                    item={item}
                    group={false}
                    onRetry={() => deliver(item.message.id)}
                    hint={
                      item.message.mine ? undefined : "Hold to report message"
                    }
                    onLongPress={
                      item.message.mine
                        ? undefined
                        : () =>
                            navigation.navigate("Report", {
                              target: {
                                kind: "message",
                                id: item.message.id,
                                name: "Message",
                              },
                            })
                    }
                  />
                )
              }
              contentContainerStyle={styles.list}
              onScroll={({ nativeEvent }) => {
                stickToBottom.current =
                  nativeEvent.contentSize.height -
                    nativeEvent.layoutMeasurement.height -
                    nativeEvent.contentOffset.y <
                  120;
              }}
              scrollEventThrottle={100}
              onContentSizeChange={() => {
                if (stickToBottom.current)
                  listRef.current?.scrollToEnd({ animated: false });
              }}
              ListEmptyComponent={
                <EmptyState
                  title="No messages yet"
                  hint="Say hello — keep it about the game or booking."
                />
              }
            />
          )}
        </View>

        <ChatComposer
          inputRef={inputRef}
          value={draft}
          onChangeText={setDraft}
          onSend={onSend}
          disabled={!peer?.canMessage}
          placeholder="Write a message…"
          label="Message"
          sendLabel="Send message"
          onVoice={sendVoice}
          onAttach={peer?.kind === "ticket" ? attach : undefined}
          onMediaError={(message) => Alert.alert("Voice message", message)}
          bottomInset={
            keyboardOpen ? spacing.sm : Math.max(insets.bottom, spacing.sm)
          }
        />
        {actionsOpen && (
          <ConversationActions
            conversationId={conversationId}
            name={peer?.name ?? title ?? "this person"}
            otherUserId={peer?.userId}
            onClose={() => setActionsOpen(false)}
            onReport={() => {
              setActionsOpen(false);
              navigation.navigate("Report", {
                target: {
                  kind: "conversation",
                  id: conversationId,
                  name: title ?? peer?.name ?? "Conversation",
                },
              });
            }}
            onChanged={() => navigation.goBack()}
          />
        )}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  ticketTip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  ticketTipText: { flex: 1, fontSize: 13, color: "#78350F" },
  flex: { flex: 1, minHeight: 0, backgroundColor: colors.surface },
  listView: { flex: 1, minHeight: 0 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: chatColors.theirsBorder,
    backgroundColor: colors.surface,
    flexShrink: 0,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  headingText: { flex: 1, minWidth: 0 },
  title: { ...typography.heading, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textDim, marginTop: 2 },
  status: {
    ...typography.bodySmall,
    color: colors.textDim,
    padding: spacing.sm,
  },
  transcript: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
    backgroundColor: chatColors.canvas,
  },
  list: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    flexGrow: 1,
    justifyContent: "flex-end",
  },
  sendError: {
    ...typography.bodySmall,
    color: colors.red,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
});
