import React, { useCallback, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { PersonalStackParamList } from "../../navigation/types";
import { Screen } from "../../components/Screen";
import { BackButton } from "../../components/BackButton";
import { Button } from "../../components/Button";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icon";
import { EmptyState } from "../../components/EmptyState";
import { LoadingState } from "../../components/LoadingState";
import { MotionPressable } from "../../components/Motion";
import { SafetyActions } from "../../components/SafetyActions";
import { Alert } from "../../services/appAlert";
import { useToast } from "../../store/ToastContext";
import {
  cancelTicketRequest,
  decideTicketRequest,
  getTicketListing,
  openTicketChat,
  requestTickets,
  withdrawTicketListing,
} from "../../services/tickets";
import {
  PAY_AFTER_TICKET,
  REQUEST_STATUS_LABELS,
  TICKET_KINDS,
  TicketListing,
  TicketRequest,
  ticketAvailability,
  ticketCountLabel,
  ticketPriceLabel,
} from "../../utils/tickets";
import { formatWhen } from "../../utils/format";
import { colors, spacing, typography, weight } from "../../theme";

type Props = NativeStackScreenProps<PersonalStackParamList, "TicketDetails">;

export function TicketDetailsScreen({ route, navigation }: Props) {
  const { ticketId } = route.params;
  const toast = useToast();
  const [ticket, setTicket] = useState<TicketListing | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">(
    "loading",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    try {
      const t = await getTicketListing(ticketId);
      setTicket(t);
      setState(t ? "ready" : "missing");
      if (t)
        setCount((c) => Math.min(Math.max(c, 1), Math.max(t.remaining, 1)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load these tickets.");
      setState("error");
    }
  }, [ticketId]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const run = async (key: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError("");
    try {
      await work();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  };

  const chat = (requestId: string, name: string) =>
    run("chat:" + requestId, async () => {
      const conversationId = await openTicketChat(requestId);
      navigation.navigate("Conversation", { conversationId, title: name });
    });

  if (state === "loading")
    return (
      <Screen>
        <BackButton onPress={() => navigation.goBack()} />
        <LoadingState label="Loading tickets" />
      </Screen>
    );
  if (!ticket)
    return (
      <Screen>
        <BackButton onPress={() => navigation.goBack()} />
        <EmptyState
          title={
            state === "error"
              ? "Couldn't load these tickets"
              : "These tickets are no longer available"
          }
          hint={state === "error" ? error : "They may have been given away."}
        />
        {state === "error" && (
          <Button title="Try again" onPress={() => void load()} />
        )}
      </Screen>
    );

  const kind = TICKET_KINDS.find((k) => k.key === ticket.kind)!;
  const started = new Date(ticket.startsAt).getTime() <= Date.now();
  const available =
    ticket.status === "open" && ticket.remaining > 0 && !started;
  const mine = ticket.myRequest;

  return (
    <Screen scroll keyboard style={styles.page}>
      <BackButton onPress={() => navigation.goBack()} />
      <View style={styles.hero}>
        <View style={styles.kind}>
          <Text style={styles.kindText}>
            {kind.emoji} Spare {kind.label.toLowerCase()} tickets
          </Text>
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {ticket.title}
        </Text>
        <View style={styles.line}>
          <Icon name="map-pin" size={15} color={colors.amberBright} />
          <Text style={styles.lineText}>{ticket.venueName}</Text>
        </View>
        <View style={styles.line}>
          <Icon name="clock" size={15} color={colors.amberBright} />
          <Text style={styles.lineText}>{formatWhen(ticket.startsAt)}</Text>
        </View>
        <View style={styles.facts}>
          <View style={styles.fact}>
            <Text style={styles.factValue}>
              {ticketPriceLabel(ticket.priceCents)}
            </Text>
            <Text style={styles.factLabel}>Price</Text>
          </View>
          <View style={styles.fact}>
            <Text style={styles.factValue}>{ticketAvailability(ticket)}</Text>
            <Text style={styles.factLabel}>Available</Text>
          </View>
        </View>
      </View>

      {!ticket.isMine && (
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel={`Posted by ${ticket.owner.name}. View profile`}
          onPress={() =>
            navigation.navigate("HostProfile", {
              userId: ticket.owner.id,
              name: ticket.owner.name,
            })
          }
          style={styles.owner}
        >
          <Avatar
            name={ticket.owner.name}
            uri={ticket.owner.avatarUrl}
            size={40}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.ownerLabel}>Posted by</Text>
            <Text style={styles.ownerName}>{ticket.owner.name}</Text>
          </View>
        </MotionPressable>
      )}

      {!!ticket.note && <Text style={styles.note}>“{ticket.note}”</Text>}

      <View style={styles.safetyLine}>
        <Icon name="shield" size={16} color={colors.warning} />
        <Text style={styles.safetyText}>
          {ticket.priceCents > 0
            ? PAY_AFTER_TICKET
            : "Collect the ticket in chat after you're approved."}
        </Text>
      </View>

      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}

      {ticket.isMine ? (
        <OwnerPanel
          ticket={ticket}
          busy={busy}
          onDecide={(r, approve) =>
            run((approve ? "approve:" : "decline:") + r.id, async () => {
              await decideTicketRequest(r.id, approve);
              toast(
                approve
                  ? `${r.name} gets ${ticketCountLabel(r.count)}`
                  : "Request declined",
                approve ? "check" : "x",
              );
            })
          }
          onChat={(r) => chat(r.id, r.name)}
          onProfile={(r) =>
            navigation.navigate("HostProfile", {
              userId: r.requesterId,
              name: r.name,
              requestNote: r.note || undefined,
            })
          }
          onWithdraw={() =>
            Alert.alert(
              "Take down these tickets?",
              "People still waiting will be told they're no longer available. Approved people keep their tickets.",
              [
                { text: "Keep", style: "cancel" },
                {
                  text: "Take down",
                  style: "destructive",
                  onPress: () =>
                    void run("withdraw", async () => {
                      await withdrawTicketListing(ticket.id);
                      toast("Tickets taken down", "check");
                    }),
                },
              ],
            )
          }
        />
      ) : mine && mine.status !== "cancelled" ? (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>
            You asked for {ticketCountLabel(mine.count)}
          </Text>
          <Text style={styles.status}>
            {mine.status === "pending"
              ? `Waiting for ${ticket.owner.name} to reply`
              : mine.status === "approved"
                ? `${ticket.owner.name} approved your request. Chat to ${
                    ticket.priceCents > 0 ? "pay and collect" : "collect"
                  } the tickets.`
                : "These tickets went to someone else."}
          </Text>
          {mine.status === "approved" && (
            <Button
              title={`Chat with ${ticket.owner.name}`}
              loading={busy === "chat:" + mine.id}
              onPress={() => void chat(mine.id, ticket.owner.name)}
            />
          )}
          {mine.status === "pending" && (
            <Button
              title="Cancel request"
              variant="ghost"
              loading={busy === "cancel"}
              onPress={() =>
                void run("cancel", async () => {
                  await cancelTicketRequest(mine.id);
                  toast("Request cancelled", "x");
                })
              }
            />
          )}
        </View>
      ) : available ? (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>How many do you need?</Text>
          <View style={styles.stepper}>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel="One fewer ticket"
              disabled={count <= 1}
              onPress={() => setCount((c) => Math.max(1, c - 1))}
              style={[styles.step, count <= 1 && styles.stepOff]}
            >
              <Icon name="minus" size={18} color={colors.text} />
            </MotionPressable>
            <Text style={styles.count} accessibilityLiveRegion="polite">
              {ticketCountLabel(count)}
            </Text>
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel="One more ticket"
              disabled={count >= ticket.remaining}
              onPress={() => setCount((c) => Math.min(ticket.remaining, c + 1))}
              style={[styles.step, count >= ticket.remaining && styles.stepOff]}
            >
              <Icon name="plus" size={18} color={colors.text} />
            </MotionPressable>
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={200}
            placeholder="Message (optional), e.g. I can collect near Kaloor"
            placeholderTextColor={colors.textFaint}
            accessibilityLabel="Message to the owner (optional)"
            style={styles.input}
            multiline
          />
          <Button
            title={`Ask for ${ticketCountLabel(count)}`}
            loading={busy === "request"}
            onPress={() =>
              void run("request", async () => {
                await requestTickets(ticket.id, count, note);
                setNote("");
                toast(`Asked ${ticket.owner.name}`, "send");
              })
            }
          />
        </View>
      ) : (
        <View style={styles.panel}>
          <Text style={styles.status}>
            {started
              ? "This show has already started."
              : "These tickets are no longer available."}
          </Text>
        </View>
      )}

      {!ticket.isMine && (
        <View style={styles.safetyActions}>
          <SafetyActions
            target={{
              kind: "ticket",
              id: ticket.id,
              userId: ticket.owner.id,
              name: ticket.owner.name,
            }}
            onReport={() =>
              navigation.navigate("Report", {
                target: { kind: "ticket", id: ticket.id, name: ticket.title },
              })
            }
            onBlocked={() => navigation.goBack()}
          />
        </View>
      )}
    </Screen>
  );
}

function OwnerPanel({
  ticket,
  busy,
  onDecide,
  onChat,
  onProfile,
  onWithdraw,
}: {
  ticket: TicketListing;
  busy: string | null;
  onDecide: (r: TicketRequest, approve: boolean) => void;
  onChat: (r: TicketRequest) => void;
  onProfile: (r: TicketRequest) => void;
  onWithdraw: () => void;
}) {
  const requests = ticket.requests ?? [];
  const open =
    ticket.status === "open" &&
    new Date(ticket.startsAt).getTime() > Date.now();
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>
        Requests{requests.length ? ` (${requests.length})` : ""}
      </Text>
      {requests.length === 0 && (
        <Text style={styles.status}>
          No requests yet. People nearby can see your tickets on Home.
        </Text>
      )}
      {requests.map((r) => (
        <View key={r.id} style={styles.request}>
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`${r.name}, ${ticketCountLabel(r.count)}. View profile`}
            onPress={() => onProfile(r)}
            style={styles.requestWho}
          >
            <Avatar name={r.name} uri={r.avatarUrl} size={36} />
            <View style={{ flex: 1 }}>
              <Text style={styles.requestName}>{r.name}</Text>
              <Text style={styles.requestMeta}>
                Wants {ticketCountLabel(r.count)} ·{" "}
                {REQUEST_STATUS_LABELS[r.status]}
              </Text>
            </View>
          </MotionPressable>
          {!!r.note && <Text style={styles.requestNote}>“{r.note}”</Text>}
          {r.status === "pending" && open && (
            <View style={styles.requestActions}>
              <Button
                title="Decline"
                variant="secondary"
                style={{ flex: 1 }}
                loading={busy === "decline:" + r.id}
                onPress={() => onDecide(r, false)}
              />
              <Button
                title="Approve"
                style={{ flex: 1 }}
                disabled={r.count > ticket.remaining}
                loading={busy === "approve:" + r.id}
                onPress={() => onDecide(r, true)}
              />
            </View>
          )}
          {r.status === "approved" && (
            <Button
              title={`Chat with ${r.name}`}
              variant="secondary"
              loading={busy === "chat:" + r.id}
              onPress={() => onChat(r)}
            />
          )}
        </View>
      ))}
      {open && (
        <Button
          title="Take down tickets"
          variant="ghost"
          loading={busy === "withdraw"}
          onPress={onWithdraw}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.md, paddingBottom: 40 },
  hero: {
    backgroundColor: colors.night,
    borderRadius: 28,
    padding: 22,
    gap: 8,
  },
  kind: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(245,158,11,0.16)",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  kindText: { color: colors.amberBright, fontSize: 13, ...weight("700") },
  title: { color: "#FFFFFF", fontSize: 26, lineHeight: 32, ...weight("800") },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  lineText: { color: "#E5E7EB", fontSize: 15, flex: 1 },
  facts: { flexDirection: "row", gap: 10, marginTop: 8 },
  fact: {
    flex: 1,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 16,
    padding: 12,
  },
  factValue: { color: "#FFFFFF", fontSize: 17, ...weight("800") },
  factLabel: { color: "#9CA3AF", fontSize: 12, marginTop: 2 },
  owner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  ownerLabel: { ...typography.caption, color: colors.textFaint },
  ownerName: { fontSize: 16, color: colors.text, ...weight("700") },
  note: { ...typography.body, color: colors.textDim, fontStyle: "italic" },
  safetyLine: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    backgroundColor: "#FEF3C7",
    borderRadius: 14,
    padding: 12,
  },
  safetyText: { flex: 1, ...typography.bodySmall, color: "#78350F" },
  error: { ...typography.bodySmall, color: colors.red },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 12,
  },
  panelTitle: { fontSize: 18, color: colors.text, ...weight("800") },
  status: { ...typography.body, color: colors.textDim },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  step: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  stepOff: { opacity: 0.35 },
  count: { fontSize: 18, color: colors.text, ...weight("800") },
  input: {
    minHeight: 70,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 12,
    textAlignVertical: "top",
    ...typography.body,
    color: colors.text,
  },
  request: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
    gap: 10,
  },
  requestWho: { flexDirection: "row", alignItems: "center", gap: 10 },
  requestName: { fontSize: 16, color: colors.text, ...weight("700") },
  requestMeta: { ...typography.bodySmall, color: colors.textDim },
  requestNote: {
    ...typography.bodySmall,
    color: colors.textDim,
    fontStyle: "italic",
  },
  requestActions: { flexDirection: "row", gap: 10 },
  safetyActions: { marginTop: spacing.sm },
});
