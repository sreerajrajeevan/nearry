import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EnterView, MotionPressable } from "./Motion";
import { Icon } from "./Icon";
import {
  TICKET_KINDS,
  TicketListing,
  ticketAvailability,
  ticketPriceLabel,
} from "../utils/tickets";
import { formatDistance, formatWhen } from "../utils/format";
import { colors, typography, weight } from "../theme";

/** A ticket-stub card: what, where, when, price and how many are left. */
export function TicketCard({
  ticket,
  onPress,
  wide = false,
}: {
  ticket: TicketListing;
  onPress: () => void;
  wide?: boolean;
}) {
  const kind = TICKET_KINDS.find((k) => k.key === ticket.kind)!;
  const where = [
    ticket.venueName,
    ticket.distanceKm != null ? formatDistance(ticket.distanceKm) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const status = ticket.isMine
    ? "Your tickets"
    : ticket.myRequest?.status === "approved"
      ? "Approved for you"
      : ticket.myRequest?.status === "pending"
        ? "Requested"
        : ticketAvailability(ticket);
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityLabel={[
        `Spare ${kind.label.toLowerCase()} tickets`,
        ticket.title,
        where,
        formatWhen(ticket.startsAt),
        ticketPriceLabel(ticket.priceCents),
        status,
      ].join(". ")}
      onPress={onPress}
      style={[styles.card, wide && styles.wide]}
    >
      <View style={styles.top}>
        <Text style={styles.kind}>
          {kind.emoji} {kind.label}
        </Text>
        <View style={styles.price}>
          <Text style={styles.priceText}>
            {ticketPriceLabel(ticket.priceCents)}
          </Text>
        </View>
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {ticket.title}
      </Text>
      <Text style={styles.meta} numberOfLines={1}>
        {formatWhen(ticket.startsAt)}
      </Text>
      <Text style={styles.meta} numberOfLines={1}>
        {where}
      </Text>
      {/* Perforation: the card reads as a ticket. */}
      <View style={styles.tear} accessible={false}>
        <View style={[styles.notch, styles.notchLeft]} />
        <View style={styles.dash} />
        <View style={[styles.notch, styles.notchRight]} />
      </View>
      <View style={styles.bottom}>
        <Icon name="tag" size={14} color={colors.amberBright} />
        <Text style={styles.status} numberOfLines={1}>
          {status}
        </Text>
      </View>
    </MotionPressable>
  );
}

/** Home row; hidden when nobody nearby has spare tickets. */
export function SpareTicketsRow({
  tickets,
  onOpen,
  onViewAll,
}: {
  tickets: TicketListing[];
  onOpen: (id: string) => void;
  onViewAll: () => void;
}) {
  if (!tickets.length) return null;
  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          🎟 Spare tickets nearby
        </Text>
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel="See all spare tickets"
          onPress={onViewAll}
          style={styles.all}
        >
          <Text style={styles.allText}>See all</Text>
          <Icon name="chevron-right" size={16} color={colors.text} />
        </MotionPressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {tickets.slice(0, 8).map((t, i) => (
          <EnterView key={t.id} index={i}>
            <TicketCard ticket={t} onPress={() => onOpen(t.id)} />
          </EnterView>
        ))}
      </ScrollView>
    </View>
  );
}

/** Entry point for posting, e.g. on the post tab. */
export function PostTicketsPrompt({ onPress }: { onPress: () => void }) {
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityLabel="Have spare movie or event tickets? Pass them on"
      onPress={onPress}
      style={styles.prompt}
    >
      <Text style={styles.promptEmoji}>🎟</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.promptTitle}>Have spare tickets?</Text>
        <Text style={styles.promptText}>
          Can't make a movie or event? Pass the tickets to someone nearby.
        </Text>
      </View>
      <Icon name="chevron-right" size={18} color={colors.text} />
    </MotionPressable>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 22 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 18, color: colors.text, ...weight("800") },
  all: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: 2 },
  allText: { ...typography.bodySmall, color: colors.text, ...weight("700") },
  row: { gap: 12, paddingRight: 16 },
  card: {
    width: 232,
    backgroundColor: colors.night,
    borderRadius: 20,
    padding: 16,
    paddingBottom: 12,
    gap: 4,
    overflow: "hidden",
  },
  wide: { width: "100%" },
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  kind: { color: colors.amberBright, fontSize: 13, ...weight("700") },
  price: {
    backgroundColor: colors.amber,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  priceText: { color: colors.night, fontSize: 13, ...weight("800") },
  title: { color: "#FFFFFF", fontSize: 17, lineHeight: 22, ...weight("800") },
  meta: { color: "#D1D5DB", fontSize: 13 },
  tear: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    marginHorizontal: -16,
  },
  notch: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.background,
  },
  notchLeft: { marginLeft: -8 },
  notchRight: { marginRight: -8 },
  dash: {
    flex: 1,
    borderTopWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "rgba(255,255,255,0.25)",
    marginHorizontal: 6,
  },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
  },
  status: {
    color: colors.amberBright,
    fontSize: 13,
    ...weight("700"),
    flex: 1,
  },
  prompt: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FEF3C7",
    borderRadius: 20,
    padding: 14,
    marginBottom: 16,
  },
  promptEmoji: { fontSize: 28 },
  promptTitle: { fontSize: 16, color: colors.text, ...weight("800") },
  promptText: { ...typography.bodySmall, color: colors.textDim },
});
