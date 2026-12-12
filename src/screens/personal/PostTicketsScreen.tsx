import React, { useState } from "react";
import { StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { PersonalStackParamList } from "../../navigation/types";
import { Screen } from "../../components/Screen";
import { BackButton } from "../../components/BackButton";
import { PageHeading } from "../../components/PageHeading";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Input } from "../../components/Input";
import { MotionPressable } from "../../components/Motion";
import { DateSheet, TimeSheet } from "../../components/DateTimeSheets";
import {
  PostLocationField,
  PostMeetingSpot,
} from "../../components/PostLocationField";
import { useToast } from "../../store/ToastContext";
import { createTicketListing } from "../../services/tickets";
import {
  MAX_TICKETS,
  TICKET_KINDS,
  TicketDraft,
  emptyTicketDraft,
  ticketCountLabel,
  validateTicketDraft,
} from "../../utils/tickets";
import { formatTime } from "../../utils/format";
import { colors, spacing, typography, weight } from "../../theme";

type Props = NativeStackScreenProps<PersonalStackParamList, "PostTickets">;

/** Pass on movie or event tickets you can't use, free or at what you paid. */
export function PostTicketsScreen({ navigation }: Props) {
  const toast = useToast();
  const [draft, setDraft] = useState<TicketDraft>(emptyTicketDraft);
  const [spot, setSpot] = useState<PostMeetingSpot | null>(null);
  const [unfinishedPlace, setUnfinishedPlace] = useState(false);
  const [picker, setPicker] = useState<"date" | "time" | null>(null);
  const [timePicked, setTimePicked] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<TicketDraft>) =>
    setDraft((d) => ({ ...d, ...patch }));

  const pickSpot = (value: PostMeetingSpot | null) => {
    setSpot(value);
    set({
      venueName: value?.name ?? "",
      location: value?.location
        ? {
            latitude: value.location.latitude,
            longitude: value.location.longitude,
            placeId: value.location.placeId,
          }
        : null,
    });
  };

  const submit = async () => {
    if (saving) return;
    const problem = unfinishedPlace
      ? "Choose the theatre or venue from the list."
      : draft.startsAt && !timePicked
        ? "Pick the show time."
        : validateTicketDraft(draft);
    if (problem) return setError(problem);
    setError("");
    setSaving(true);
    try {
      const id = await createTicketListing(draft);
      toast("Tickets posted", "check");
      navigation.replace("TicketDetails", { ticketId: id });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't post the tickets.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen scroll keyboard style={styles.page}>
      <BackButton onPress={() => navigation.goBack()} />
      <PageHeading
        title="Spare tickets"
        greeting="Can't make it? Pass them on"
      />

      <Text style={styles.label}>What are the tickets for?</Text>
      <View style={styles.kinds}>
        {TICKET_KINDS.map((k) => {
          const on = draft.kind === k.key;
          return (
            <MotionPressable
              key={k.key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={k.label}
              onPress={() => set({ kind: k.key })}
              style={[styles.kind, on && styles.kindOn]}
            >
              <Text style={styles.kindEmoji}>{k.emoji}</Text>
              <Text style={[styles.kindText, on && styles.kindTextOn]}>
                {k.label}
              </Text>
            </MotionPressable>
          );
        })}
      </View>

      <Input
        label={draft.kind === "event" ? "Event name" : "Movie name"}
        value={draft.title}
        onChangeText={(title) => set({ title })}
        maxLength={80}
        placeholder={
          draft.kind === "event" ? "e.g. Comedy night" : "e.g. Night show"
        }
      />

      <PostLocationField
        value={spot}
        onChange={pickSpot}
        onDraftChange={setUnfinishedPlace}
        label="Theatre or venue *"
        placesOnly
        required
      />

      <Text style={styles.label}>Show time</Text>
      <View style={styles.when}>
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="Choose the show date"
          onPress={() => setPicker("date")}
          style={styles.whenField}
        >
          <Icon name="calendar" size={18} color={colors.text} />
          <Text style={styles.whenText}>
            {draft.startsAt
              ? draft.startsAt.toLocaleDateString("en-IN", {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                })
              : "Date"}
          </Text>
        </MotionPressable>
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="Choose the show time"
          onPress={() => setPicker("time")}
          style={styles.whenField}
        >
          <Icon name="clock" size={18} color={colors.text} />
          <Text style={styles.whenText}>
            {draft.startsAt && timePicked
              ? formatTime(draft.startsAt.toISOString())
              : "Time"}
          </Text>
        </MotionPressable>
      </View>

      <Text style={styles.label}>How many tickets?</Text>
      <View style={styles.stepper}>
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="One fewer ticket"
          disabled={draft.quantity <= 1}
          onPress={() => set({ quantity: Math.max(1, draft.quantity - 1) })}
          style={[styles.step, draft.quantity <= 1 && styles.stepOff]}
        >
          <Icon name="minus" size={18} color={colors.text} />
        </MotionPressable>
        <Text style={styles.count} accessibilityLiveRegion="polite">
          {ticketCountLabel(draft.quantity)}
        </Text>
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="One more ticket"
          disabled={draft.quantity >= MAX_TICKETS}
          onPress={() =>
            set({ quantity: Math.min(MAX_TICKETS, draft.quantity + 1) })
          }
          style={[styles.step, draft.quantity >= MAX_TICKETS && styles.stepOff]}
        >
          <Icon name="plus" size={18} color={colors.text} />
        </MotionPressable>
      </View>

      <Text style={styles.label}>Price</Text>
      <View style={styles.kinds}>
        {[
          { free: true, label: "Free" },
          { free: false, label: "Ask what I paid" },
        ].map((o) => {
          const on = draft.free === o.free;
          return (
            <MotionPressable
              key={o.label}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => set({ free: o.free })}
              style={[styles.kind, on && styles.kindOn]}
            >
              <Text style={[styles.kindText, on && styles.kindTextOn]}>
                {o.label}
              </Text>
            </MotionPressable>
          );
        })}
      </View>
      {!draft.free && (
        <View style={styles.paid}>
          <Input
            label="Price per ticket (₹)"
            value={draft.price}
            onChangeText={(price) => set({ price })}
            keyboardType="decimal-pad"
            placeholder="e.g. 180"
            maxLength={9}
          />
          <View style={styles.confirm}>
            <Switch
              value={draft.atOrBelowCost}
              onValueChange={(atOrBelowCost) => set({ atOrBelowCost })}
              accessibilityLabel="This is not more than I paid"
              trackColor={{ true: colors.amber, false: colors.border }}
            />
            <Text style={styles.confirmText}>
              This is not more than I paid. Selling tickets for profit isn't
              allowed on Nearry.
            </Text>
          </View>
        </View>
      )}

      <Text style={styles.label}>Note (optional)</Text>
      <TextInput
        value={draft.note}
        onChangeText={(note) => set({ note })}
        maxLength={300}
        multiline
        placeholder="e.g. Recliner seats, row H. I can share the QR in chat."
        placeholderTextColor={colors.textFaint}
        accessibilityLabel="Note (optional)"
        style={styles.note}
      />

      <View style={styles.tip}>
        <Icon name="info" size={16} color={colors.textDim} />
        <Text style={styles.tipText}>
          People nearby can ask for them. You choose who gets them, then chat to
          hand them over. Nearry never takes payment.
        </Text>
      </View>

      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <Button
        title="Post tickets"
        loading={saving}
        onPress={() => void submit()}
      />

      {picker === "date" && (
        <DateSheet
          visible
          value={draft.startsAt}
          onPick={(startsAt) => {
            set({ startsAt });
            // Straight on to the time, unless one was already chosen.
            setPicker(timePicked ? null : "time");
          }}
          onClose={() => setPicker(null)}
        />
      )}
      {picker === "time" && (
        <TimeSheet
          visible
          value={draft.startsAt}
          onPick={(startsAt) => {
            set({ startsAt });
            setTimePicked(true);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.md, paddingBottom: 48 },
  label: { ...typography.label, color: colors.text, marginTop: 4 },
  kinds: { flexDirection: "row", gap: 10 },
  kind: {
    flex: 1,
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  kindOn: { borderColor: colors.night, backgroundColor: colors.night },
  kindEmoji: { fontSize: 20 },
  kindText: { fontSize: 15, color: colors.text, ...weight("700") },
  kindTextOn: { color: "#FFFFFF" },
  when: { flexDirection: "row", gap: 10 },
  whenField: {
    flex: 1,
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  whenText: { ...typography.body, color: colors.text, flex: 1 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 6,
  },
  step: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceRaised,
  },
  stepOff: { opacity: 0.35 },
  count: { fontSize: 18, color: colors.text, ...weight("800") },
  paid: { gap: 10 },
  confirm: { flexDirection: "row", gap: 12, alignItems: "center" },
  confirmText: { flex: 1, ...typography.bodySmall, color: colors.textDim },
  note: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    backgroundColor: colors.surface,
    textAlignVertical: "top",
    ...typography.body,
    color: colors.text,
  },
  tip: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 14,
    padding: 12,
  },
  tipText: { flex: 1, ...typography.bodySmall, color: colors.textDim },
  error: { ...typography.bodySmall, color: colors.red },
});
