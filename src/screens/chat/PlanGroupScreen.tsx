import { unconfirmedMessages } from "../../utils/chatOutbox";
import { sendGroupVoice } from "../../services/chatMedia";
import { useChatOutbox } from "../../hooks/useChatOutbox";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { PersonalStackParamList } from "../../navigation/types";
import { useAuth } from "../../store/AuthContext";
import { Alert } from "../../services/appAlert";
import { AppAlertHost } from "../../components/AppAlertHost";
import {
  getPlanGroup,
  leavePlanGroup,
  listPlanGroupEvents,
  listPlanGroupMessages,
  markPlanGroupRead,
  renamePlanGroup,
  sendPlanGroupMessage,
  toPlanGroupMessage,
  subscribeToPlanGroup,
  PlanGroup,
  PlanGroupMessage,
} from "../../services/planGroups";
import { blockUser } from "../../services/safety";
import { Icon } from "../../components/Icon";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { EmptyState } from "../../components/EmptyState";
import { setActiveChat } from "../../services/activeChat";
import { LoadingState } from "../../components/LoadingState";
import { colors, weight } from "../../theme";
import { planChatReminder, planChatTime } from "../../utils/planChatSchedule";
import {
  buildTimeline,
  type MembershipEvent,
  type TimelineItem,
} from "../../utils/chatTimeline";
import {
  ChatComposer,
  chatColors,
  DayChip,
  EventLine,
  MessageRow,
  PlanChatCard,
} from "../../components/chat/ChatParts";
import { useReducedMotion } from "../../store/MotionContext";
import { mergeRefreshed, refreshWindow } from "../../utils/chatWindow";

type Props = NativeStackScreenProps<PersonalStackParamList, "PlanGroup">;
export function PlanGroupScreen({ route, navigation }: Props) {
  const { profile } = useAuth(),
    myId = profile?.id ?? "";
  const reduced = useReducedMotion();
  const [now, setNow] = useState(Date.now());
  const address = route.params,
    roomKey = JSON.stringify(address) + myId;
  const [group, setGroup] = useState<PlanGroup | null>(null),
    [messages, setMessages] = useState<PlanGroupMessage[]>([]),
    [events, setEvents] = useState<MembershipEvent[]>([]);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading"),
    [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [details, setDetails] = useState(false),
    [name, setName] = useState(""),
    [working, setWorking] = useState(false),
    [older, setOlder] = useState(false),
    [hasOlder, setHasOlder] = useState(false);
  const leaveTarget = useRef<{ id: string; hostId: string } | null>(null);
  const focused = useRef(false),
    generation = useRef(0),
    currentRoom = useRef(roomKey),
    lastLoadAt = useRef(0),
    loading = useRef(false),
    loadAgain = useRef(false),
    markedRead = useRef<string | null>(null);
  currentRoom.current = roomKey;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const detailsRef = useRef(details);
  detailsRef.current = details;
  const list = useRef<FlatList<TimelineItem<PlanGroupMessage>>>(null),
    stick = useRef(true);
  const insets = useSafeAreaInsets(),
    [keyboard, setKeyboard] = useState(Keyboard.isVisible());
  useEffect(() => {
    setGroup(null);
    setMessages([]);
    setEvents([]);
    setDraft("");
    setDetails(false);
    setState("loading");
    leaveTarget.current = null;
    markedRead.current = null;
  }, [roomKey]);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboard(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboard(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const load = useCallback(async () => {
    if (currentRoom.current !== roomKey) return;
    lastLoadAt.current = Date.now();
    const ticket = ++generation.current;
    try {
      const pageSize = refreshWindow(messagesRef.current.length);
      // After the first load the group id is known, so the group and its
      // newest messages are fetched together instead of one after another.
      const knownId = leaveTarget.current?.id;
      const [next, early] = await Promise.all([
        getPlanGroup(address, myId),
        knownId
          ? listPlanGroupMessages(knownId, myId, undefined, pageSize).catch(
              () => null,
            )
          : null,
      ]);
      const page =
        early && next.id === knownId
          ? early
          : await listPlanGroupMessages(next.id, myId, undefined, pageSize);
      // The newest window is authoritative; older pages already loaded with
      // "Load earlier" stay on screen.
      const merged = mergeRefreshed(messagesRef.current, page, pageSize);
      const keptOlder = merged.length > page.length;
      const full = page.length === pageSize;
      // Join/leave lines for the loaded span (all of them when it's the
      // whole chat), so lines never appear above the oldest loaded message.
      const lines = await listPlanGroupEvents(
        next,
        full ? merged[0]?.createdAt : undefined,
      );
      if (
        !focused.current ||
        ticket !== generation.current ||
        currentRoom.current !== roomKey
      )
        return;
      setGroup(next);
      leaveTarget.current = { id: next.id, hostId: next.hostId };
      if (!detailsRef.current) setName(next.name);
      // Refresh an authoritative window: removed/blocked messages must disappear.
      setMessages(merged);
      setEvents(lines);
      setHasOlder((before) => (keptOlder ? before : full));
      setState("ready");
      setError("");
      // Only when something newer arrived: every refresh used to send it.
      const newest = page[page.length - 1];
      if (newest && stick.current && markedRead.current !== newest.id)
        void markPlanGroupRead(next.id, myId, newest).then(
          () => {
            if (currentRoom.current === roomKey) markedRead.current = newest.id;
          },
          () => {},
        );
    } catch (e) {
      if (
        focused.current &&
        ticket === generation.current &&
        currentRoom.current === roomKey
      ) {
        setGroup(null);
        setMessages([]);
        setState("error");
        setError(
          e instanceof Error ? e.message : "Could not load the plan group.",
        );
      }
    }
  }, [roomKey]);
  // Live updates often arrive in bursts (several messages, a join): one
  // refresh runs at a time and at most one more follows it.
  const refresh = useCallback(() => {
    if (loading.current) {
      loadAgain.current = true;
      return;
    }
    loading.current = true;
    void load().finally(() => {
      loading.current = false;
      if (loadAgain.current) {
        loadAgain.current = false;
        refreshRef.current();
      }
    });
  }, [load]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setNow(Date.now());
      refresh();
      const app = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          setNow(Date.now());
          refresh();
        }
      });
      // A safety net for missed live updates; skipped when the chat has
      // just refreshed anyway.
      const timer = setInterval(() => {
        if (AppState.currentState === "active") {
          setNow(Date.now());
          if (Date.now() - lastLoadAt.current >= 25_000) refresh();
        }
      }, 30000);
      return () => {
        focused.current = false;
        generation.current++;
        app.remove();
        clearInterval(timer);
      };
    }, [refresh]),
  );
  useFocusEffect(
    useCallback(() => {
      if (!group?.id) return;
      const stopActive = setActiveChat(group.id);
      const stop = subscribeToPlanGroup(
        group.id,
        () => refresh(),
        group.postId,
      );
      return () => {
        stopActive();
        stop();
      };
    }, [group?.id, refresh]),
  );
  const outbox = useChatOutbox(roomKey);
  const deliver = (id: string) => {
    if (!group || group.cancelled) return;
    const room = roomKey;
    void outbox.deliver(id, async (body, key, media) => {
      const message = media
        ? toPlanGroupMessage(
            await sendGroupVoice(group.id, myId, media, key),
            myId,
          )
        : await sendPlanGroupMessage(group.id, myId, body, key);
      if (currentRoom.current !== room) return;
      ++generation.current;
      setMessages((current) =>
        current.some((m) => m.id === message.id)
          ? current
          : [...current, message].sort((a, b) => a.seq - b.seq),
      );
      if (focused.current) void load();
    });
  };
  const send = () => {
    if (!group || group.cancelled) return;
    const id = outbox.enqueue(draftRef.current);
    if (!id) return;
    draftRef.current = "";
    setDraft("");
    stick.current = true;
    deliver(id);
  };
  const sendVoice = (uri: string, durationMs: number) => {
    if (!group || group.cancelled) return;
    const id = outbox.enqueue("", { kind: "voice", uri, durationMs });
    if (!id) return;
    stick.current = true;
    deliver(id);
  };
  const leave = () => {
    const target = group ?? leaveTarget.current;
    if (!target || working) return;
    Alert.alert(
      "Leave this plan and group?",
      "Your spot will be released and you’ll lose access to the group chat.",
      [
        { text: "Stay", style: "cancel" },
        {
          text: "Leave plan",
          style: "destructive",
          onPress: async () => {
            setWorking(true);
            try {
              await leavePlanGroup(target.id, myId);
              setDetails(false);
              setGroup(null);
              setMessages([]);
              leaveTarget.current = null;
              setState("error");
              setError("You’ve left the plan. Your spot has been released.");
              navigation.goBack();
            } catch (e) {
              Alert.alert(
                "Could not leave",
                e instanceof Error ? e.message : "Please retry.",
              );
            } finally {
              setWorking(false);
            }
          },
        },
      ],
    );
  };
  const saveName = async () => {
    if (!group || working) return;
    setWorking(true);
    try {
      await renamePlanGroup(group.id, name, myId);
      await load();
    } catch (e) {
      Alert.alert(
        "Could not rename group",
        e instanceof Error ? e.message : "Please retry.",
      );
    } finally {
      setWorking(false);
    }
  };
  const loadOlder = async () => {
    if (!group || older || !messages.length) return;
    setOlder(true);
    const room = roomKey;
    try {
      const page = await listPlanGroupMessages(group.id, myId, messages[0].seq);
      if (!focused.current || currentRoom.current !== room) return;
      const more = page.length === 60;
      const lines = await listPlanGroupEvents(
        group,
        more ? page[0]?.createdAt : undefined,
      );
      if (!focused.current || currentRoom.current !== room) return;
      setEvents(lines);
      setHasOlder(more);
      setMessages((current) =>
        [...page, ...current].filter(
          (m, i, a) => a.findIndex((x) => x.id === m.id) === i,
        ),
      );
    } catch (e) {
      Alert.alert(
        "Could not load earlier messages",
        e instanceof Error ? e.message : "Please retry.",
      );
    } finally {
      if (currentRoom.current === room) setOlder(false);
    }
  };
  const reminder = group ? planChatReminder(group, group.planTitle, now) : null;
  const displayed = [
    ...messages,
    ...unconfirmedMessages(outbox.pending, messages).map((m) => ({
      ...m,
      senderId: myId,
      senderName: profile?.displayName ?? "You",
      mine: true,
      seq: Number.MAX_SAFE_INTEGER,
    })),
  ];
  const timeline = buildTimeline(displayed, events, {
    now: new Date(now),
    myId,
  });
  return (
    <KeyboardAvoidingView style={styles.flex} behavior="padding">
      <SafeAreaView style={styles.flex} edges={["top", "left", "right"]}>
        <View style={styles.heading}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={styles.iconButton}
          >
            <Icon name="arrow-left" size={22} />
          </TouchableOpacity>
          <Avatar name={group?.name ?? "Plan group"} size={38} />
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Group details"
            disabled={!group}
            onPress={() => {
              Keyboard.dismiss();
              setName(group?.name ?? "");
              setDetails(true);
            }}
            style={styles.headingCopy}
          >
            <Text style={styles.title} numberOfLines={1}>
              {group?.name ?? "Plan group"}
            </Text>
            <Text style={styles.help}>
              {group
                ? `${group.memberCount} ${group.memberCount === 1 ? "member" : "members"} · View group details`
                : "Only the host and approved members"}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Group options"
            disabled={!group}
            onPress={() => {
              Keyboard.dismiss();
              setName(group?.name ?? "");
              setDetails(true);
            }}
            style={styles.iconButton}
          >
            <Icon name="more-vertical" size={21} />
          </TouchableOpacity>
        </View>
        {group && !group.cancelled && (
          <View style={styles.cardBand}>
            <PlanChatCard
              startsAt={group.startsAt}
              title={group.planTitle}
              place={group.venueName}
              going={group.memberCount}
              soon={!!reminder}
              whenText={
                reminder
                  ? `${planChatTime(group, now)} · ${reminder.short}`
                  : planChatTime(group, now)
              }
              onPress={() =>
                navigation.navigate("PostDetails", { postId: group.postId })
              }
            />
          </View>
        )}
        {group?.cancelled && (
          <Text style={styles.notice}>
            The plan was cancelled. This group is read-only.
          </Text>
        )}
        <View style={styles.transcript}>
          {state === "loading" ? (
            <LoadingState label="Opening your plan group…" />
          ) : state === "error" ? (
            <View style={{ padding: 20 }}>
              <EmptyState title="Group unavailable" hint={error} />
              <Button title="Retry" onPress={() => void load()} />
              {leaveTarget.current && leaveTarget.current.hostId !== myId && (
                <Button
                  title="Leave group & plan"
                  variant="danger"
                  loading={working}
                  onPress={leave}
                />
              )}
              <Button
                title="Back to conversations"
                variant="ghost"
                onPress={() => navigation.goBack()}
              />
            </View>
          ) : (
            <FlatList
              ref={list}
              data={timeline}
              keyExtractor={(item) => item.key}
              style={styles.listView}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={
                Platform.OS === "ios" ? "interactive" : "on-drag"
              }
              contentContainerStyle={styles.list}
              onScroll={({ nativeEvent: e }) => {
                stick.current =
                  e.contentSize.height -
                    e.layoutMeasurement.height -
                    e.contentOffset.y <
                  120;
              }}
              scrollEventThrottle={100}
              onLayout={() => {
                if (stick.current)
                  list.current?.scrollToEnd({ animated: false });
              }}
              onContentSizeChange={() => {
                if (stick.current)
                  list.current?.scrollToEnd({ animated: false });
              }}
              ListHeaderComponent={
                hasOlder ? (
                  <Button
                    title="Load earlier messages"
                    variant="ghost"
                    loading={older}
                    onPress={() => {
                      stick.current = false;
                      void loadOlder();
                    }}
                  />
                ) : null
              }
              ListEmptyComponent={
                <EmptyState
                  title="Your plan, your people"
                  hint="Say hello. Approved members will join this group automatically."
                />
              }
              renderItem={({ item }) =>
                item.type === "day" ? (
                  <DayChip label={item.label} />
                ) : item.type === "event" ? (
                  <EventLine text={item.text} />
                ) : (
                  <MessageRow
                    item={item}
                    group
                    onRetry={() => deliver(item.message.id)}
                    hint={
                      item.message.mine
                        ? undefined
                        : "Hold to report this message"
                    }
                    onLongPress={
                      item.message.mine
                        ? undefined
                        : () =>
                            navigation.navigate("Report", {
                              target: {
                                kind: "plan_message",
                                id: item.message.id,
                                name: "Group message",
                              },
                            })
                    }
                  />
                )
              }
            />
          )}
        </View>

        {/* No message box while the group can't be opened. */}
        {state !== "error" && (
          <ChatComposer
            value={draft}
            onChangeText={setDraft}
            onSend={() => void send()}
            disabled={!group || group.cancelled}
            placeholder="Message your group…"
            label="Group message"
            sendLabel="Send group message"
            onVoice={sendVoice}
            onMediaError={(message) => Alert.alert("Voice message", message)}
            bottomInset={keyboard ? 8 : Math.max(insets.bottom, 8)}
          />
        )}
        <Modal
          visible={details && !!group}
          transparent
          animationType={reduced ? "none" : "slide"}
          onRequestClose={() => setDetails(false)}
        >
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <Pressable
              style={styles.scrim}
              onPress={() => {
                if (!working) setDetails(false);
              }}
            >
              <Pressable
                style={[
                  styles.sheet,
                  { paddingBottom: Math.max(insets.bottom, 20) },
                ]}
                onPress={(e) => e.stopPropagation()}
              >
                <ScrollView keyboardShouldPersistTaps="handled">
                  <View style={styles.heading}>
                    <Text
                      accessibilityRole="header"
                      style={[styles.title, { flex: 1 }]}
                    >
                      Plan group
                    </Text>
                    <Button
                      title="Done"
                      variant="ghost"
                      disabled={working}
                      onPress={() => setDetails(false)}
                    />
                  </View>
                  <Text style={styles.help}>{group?.planTitle}</Text>
                  {group?.hostId === myId ? (
                    <>
                      <Input
                        label="Group name"
                        value={name}
                        onChangeText={setName}
                        maxLength={80}
                        editable={!working}
                      />
                      <Button
                        title="Save group name"
                        variant="secondary"
                        loading={working}
                        onPress={() => void saveName()}
                      />
                    </>
                  ) : (
                    <Text style={styles.title}>{group?.name}</Text>
                  )}
                  <Button
                    title="View plan"
                    variant="ghost"
                    onPress={() => {
                      if (group) {
                        setDetails(false);
                        navigation.navigate("PostDetails", {
                          postId: group.postId,
                        });
                      }
                    }}
                  />
                  <Text style={styles.help}>
                    Members join when approved by the host. Leaving also
                    releases your place in the plan.
                  </Text>
                  {group?.members?.map((member) => (
                    <View key={member.id} style={styles.member}>
                      <Avatar name={member.name} size={32} />
                      <Text style={[styles.body, { flex: 1 }]}>
                        {member.name}
                        {member.host ? " · Host" : ""}
                        {member.id === myId ? " · You" : ""}
                      </Text>
                      {member.id !== myId && (
                        <>
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={`Report ${member.name}`}
                            style={styles.iconButton}
                            onPress={() => {
                              setDetails(false);
                              navigation.navigate("Report", {
                                target: {
                                  kind: "user",
                                  id: member.id,
                                  name: member.name,
                                },
                              });
                            }}
                          >
                            <Icon name="flag" size={16} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={`Block ${member.name}`}
                            style={styles.iconButton}
                            onPress={() =>
                              Alert.alert(
                                "Block this person?",
                                "Their messages will be hidden. Blocking the host also removes access to this group; you can still leave the plan.",
                                [
                                  { text: "Cancel", style: "cancel" },
                                  {
                                    text: "Block",
                                    style: "destructive",
                                    onPress: async () => {
                                      try {
                                        await blockUser(
                                          member.id,
                                          true,
                                          member.name,
                                        );
                                        setDetails(false);
                                        await load();
                                      } catch (e) {
                                        Alert.alert(
                                          "Could not block",
                                          e instanceof Error
                                            ? e.message
                                            : "Please retry.",
                                        );
                                      }
                                    },
                                  },
                                ],
                              )
                            }
                          >
                            <Icon name="slash" size={16} />
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  ))}
                  {group?.hostId === myId ? (
                    <Text style={styles.help}>
                      You’re the host. To end the plan, use Cancel plan on its
                      details page.
                    </Text>
                  ) : (
                    <Button
                      title="Leave group & plan"
                      variant="danger"
                      loading={working}
                      onPress={leave}
                    />
                  )}
                </ScrollView>
              </Pressable>
            </Pressable>
          </KeyboardAvoidingView>
          {/* Block and leave confirmations must open above this sheet. */}
          {details && <AppAlertHost />}
        </Modal>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  cardBand: { backgroundColor: chatColors.canvas },
  listView: { flex: 1, minHeight: 0 },
  flex: { flex: 1, backgroundColor: colors.surface },
  heading: {
    flexDirection: "row",
    gap: 9,
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: chatColors.theirsBorder,
    backgroundColor: colors.surface,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headingCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, ...weight("700"), color: colors.text },
  help: {
    fontSize: 11,
    lineHeight: 17,
    color: colors.textDim,
    marginVertical: 5,
  },
  notice: {
    padding: 12,
    fontSize: 12,
    color: colors.textDim,
    backgroundColor: colors.amberSoft,
  },
  transcript: { flex: 1, minHeight: 0, backgroundColor: chatColors.canvas },
  list: { paddingHorizontal: 12, paddingBottom: 12, flexGrow: 1 },
  body: { fontSize: 14, lineHeight: 21, color: colors.text },
  error: { color: colors.red, fontSize: 12, padding: 12 },
  scrim: { flex: 1, backgroundColor: "#0008", justifyContent: "flex-end" },
  sheet: {
    maxHeight: "85%",
    backgroundColor: colors.background,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    padding: 18,
  },
  member: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
