import { partyLimit, partyLimitNote } from "../../utils/partySize";
import { LoadingState } from "../../components/LoadingState";
import { haptic } from "../../services/haptics";
import { useToast } from "../../store/ToastContext";
import { SafetyActions } from "../../components/SafetyActions";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Modal,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { useReducedMotion } from "../../store/MotionContext";
import { offerAvailabilityLabel } from "../../utils/offerDiscovery";
import { useLiveQuery } from "../../hooks/useLiveQuery";
import { bookingState } from "../../utils/flowState";
import { Screen } from "../../components/Screen";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { EmptyState } from "../../components/EmptyState";
import { colors, typography, spacing, weight } from "../../theme";
import { PersonalStackParamList } from "../../navigation/types";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useAuth } from "../../store/AuthContext";
import {
  getOffer,
  claimWalkInOffer,
  hasWalkInClaim,
} from "../../services/offers";
import {
  listOfferSlots,
  AvailableSlot,
  bookOffer,
  cancelBooking,
  listMyBookings,
  MAX_PARTY_SIZE,
  subscribeToBookings,
} from "../../services/bookings";
import { Alert } from "../../services/appAlert";
import { useMyRequests } from "../../store/MyRequestsContext";
import { Offer } from "../../services/mappers";
import { Icon } from "../../components/Icon";
import { LoadingImage } from "../../components/LoadingImage";
import { ActivityArt } from "../../components/ActivityArt";
import { activityArtwork } from "../../utils/activityArtwork";
import { formatTime, formatWhen } from "../../utils/format";
import {
  bookingTotal,
  formatRupees,
  offerPayment,
} from "../../utils/offerPrice";
import { getOrCreateConversation } from "../../services/chat";
import { ModalSafeArea } from "../../components/ModalSafeArea";

type Props = NativeStackScreenProps<PersonalStackParamList, "OfferDetails">;

/** Offer details + booking. Capacity enforced atomically server-side. */
export function OfferDetailsScreen({ route, navigation }: Props) {
  const { offerId } = route.params;
  const { profile } = useAuth();
  const [daySel, setDaySel] = useState("");
  const [slotId, setSlotId] = useState("");
  const [partySize, setPartySize] = useState(1);
  const [formError, setFormError] = useState("");
  const [booking, setBooking] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [messaging, setMessaging] = useState<string | null>(null);
  const refreshMine = useMyRequests()?.refresh;
  const toast = useToast();
  const [photoFailed, setPhotoFailed] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const reducedMotion = useReducedMotion();
  const {
    data,
    state,
    refresh: load,
  } = useLiveQuery(
    `offer:${offerId}:${profile?.id}`,
    async () => {
      const [offer, slots, bookings] = await Promise.all([
        getOffer(offerId),
        listOfferSlots(offerId),
        profile ? listMyBookings(profile.id) : Promise.resolve([]),
      ]);
      if (!offer) throw new Error("Offer not found.");
      const claimed =
        offer.walkIn && profile ? await hasWalkInClaim(offerId) : false;
      return { offer, slots, bookings, claimed };
    },
    subscribeToBookings,
  );
  const offer = data?.offer,
    slots = data?.slots ?? [];
  // My upcoming, still-active bookings for this offer (one per day at most).
  const mine = useMemo(
    () =>
      (data?.bookings ?? [])
        .filter((b) => b.offerId === offerId && bookingState(b).canCancel)
        .sort((a, b) => Date.parse(a.slot) - Date.parse(b.slot)),
    [data, offerId],
  );

  const dayKey = (iso: string) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };

  /** Slots grouped by local calendar day, earliest first. */
  const days = useMemo(() => {
    const map = new Map<
      string,
      { key: string; date: Date; slots: AvailableSlot[] }
    >();
    for (const s of [...slots].sort(
      (a, b) =>
        new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
    )) {
      const k = dayKey(s.starts_at);
      let g = map.get(k);
      if (!g) {
        const d = new Date(s.starts_at);
        g = {
          key: k,
          date: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
          slots: [],
        };
        map.set(k, g);
      }
      g.slots.push(s);
    }
    return [...map.values()];
  }, [slots]);

  const bookedDays = useMemo(
    () => new Set(mine.map((b) => dayKey(b.slot))),
    [mine],
  );
  // Days I can still book: not already booked by me.
  const bookableDays = days.filter((d) => !bookedDays.has(d.key));
  const activeDay =
    days.find((d) => d.key === daySel && !bookedDays.has(d.key)) ??
    days.find((d) => !bookedDays.has(d.key));

  const onSelectDay = (key: string) => {
    setDaySel(key);
    const g = days.find((d) => d.key === key);
    setSlotId(g?.slots.find((s) => s.seats_left > 0)?.id ?? "");
    setPartySize(1);
  };

  useEffect(() => {
    setPartySize(1);
    setSlotId("");
    setDaySel("");
  }, [offerId]);
  useEffect(() => {
    if (!data) return;
    const open = (s: AvailableSlot) =>
      s.seats_left > 0 && !bookedDays.has(dayKey(s.starts_at));
    const selected =
      data.slots.find((s) => s.id === slotId && open(s)) ??
      data.slots.find(open);
    setSlotId(selected?.id ?? "");
    if (selected) {
      setDaySel(dayKey(selected.starts_at));
      setPartySize((size) => Math.min(size, partyLimit(selected.seats_left)));
    }
  }, [data, bookedDays]);

  const onBook = async () => {
    if (booking) return;
    setFormError("");
    if (!profile) {
      setFormError("Sign in to book.");
      return;
    }
    const slot = slots.find((s) => s.id === slotId);
    if (!slot || slot.seats_left < partySize) {
      setFormError("Choose an available slot with enough seats.");
      return;
    }
    setBooking(true);
    try {
      const { confirmed } = await bookOffer(offerId, slot.id, partySize);
      haptic("success");
      void refreshMine?.();
      toast(
        confirmed
          ? "Booking confirmed · show your pass from Activity at the venue"
          : `Booking requested · ${offer?.businessName ?? "The business"} will confirm`,
        confirmed ? "check" : "clock",
      );
      await load(true);
    } catch (e) {
      setFormError(
        e instanceof Error ? e.message : "Could not book. Please try again.",
      );
      await load(true);
    } finally {
      setBooking(false);
    }
  };

  const onCancel = (bookingId: string) =>
    Alert.alert("Cancel this booking?", "Your place will be released.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Cancel booking",
        style: "destructive",
        onPress: () => {
          setCancelling(bookingId);
          void cancelBooking(bookingId)
            .then(() => {
              void refreshMine?.();
              toast("Booking cancelled", "x");
              return load(true);
            })
            .catch((e) =>
              setFormError(
                e instanceof Error ? e.message : "Could not cancel. Try again.",
              ),
            )
            .finally(() => setCancelling(null));
        },
      },
    ]);

  const onMessage = async (bookingId: string) => {
    if (!offer || messaging) return;
    setMessaging(bookingId);
    try {
      const conversationId = await getOrCreateConversation(offer.businessId, {
        bookingId,
      });
      navigation.navigate("Conversation", {
        conversationId,
        title: offer.businessName,
      });
    } catch (e) {
      Alert.alert(
        "Could not open chat",
        e instanceof Error ? e.message : "Please try again.",
      );
    } finally {
      setMessaging(null);
    }
  };

  if (state === "loading") {
    return (
      <Screen padded>
        <LoadingState label="Loading this offer…" layout="detail" />
      </Screen>
    );
  }
  if (state === "error" || !offer) {
    return (
      <Screen padded>
        <EmptyState
          title="Couldn't load this offer"
          hint="It may have ended."
        />
        <Button title="Retry" onPress={() => void load()} />
        <Button
          title="Go back"
          variant="ghost"
          onPress={() => navigation.goBack()}
        />
      </Screen>
    );
  }

  const ends = new Date(offer.endsAt).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
  const payment = offerPayment(
    offer.priceCents,
    offer.walkIn ? 1 : partySize,
    offer.pricePerYear,
  );
  const remaining =
    offer.maxRedemptions == null
      ? null
      : Math.max(0, offer.maxRedemptions - offer.redemptions);
  const claim = async () => {
    if (booking) return;
    if (!profile) {
      setFormError("Sign in to claim this offer.");
      return;
    }
    setBooking(true);
    setFormError("");
    try {
      await claimWalkInOffer(offerId);
      haptic("success");
      void refreshMine?.();
      toast(
        offer?.autoConfirm
          ? "Booking confirmed · show your pass from Activity at the venue"
          : `Claim sent · ${offer?.businessName ?? "The business"} will confirm`,
        offer?.autoConfirm ? "check" : "clock",
      );
      await load(true);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Could not claim this offer.",
      );
      void load();
    } finally {
      setBooking(false);
    }
  };
  const selectedSlot = slots.find((s) => s.id === slotId);
  const seatsLeft = selectedSlot?.seats_left ?? offer.slotCapacity;
  const maxParty = partyLimit(seatsLeft);
  const partyNote = partyLimitNote(partySize, seatsLeft);
  const headline =
    typeof offer.discountPct === "number" && offer.discountPct > 0
      ? `${offer.discountPct}% OFF`
      : offer.priceCents === 0
        ? "FREE"
        : null;
  const availability = offerAvailabilityLabel(offer);
  const closePoster = () => setPosterOpen(false);
  return (
    <Screen padded={false}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.toolbar}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => navigation.goBack()}
            style={styles.back}
          >
            <Icon name="arrow-left" size={20} color={colors.ink} />
          </TouchableOpacity>
        </View>
        {offer.coverPhotoUrl && !photoFailed ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="View full offer poster"
            style={styles.hero}
            activeOpacity={0.85}
            onPress={() => {
              setPosterFailed(false);
              setPosterOpen(true);
            }}
          >
            <LoadingImage
              source={{ uri: offer.coverPhotoUrl }}
              fullSize
              style={StyleSheet.absoluteFillObject}
              resizeMode="contain"
              onError={() => setPhotoFailed(true)}
            />
          </TouchableOpacity>
        ) : (
          <View style={styles.heroArt}>
            <ActivityArt
              artwork={activityArtwork({
                title: offer.title,
                description: `${offer.description} ${offer.businessName}`,
              })}
              size={120}
            />
          </View>
        )}
        <View style={styles.sheet}>
          {(headline || availability) && (
            <View style={styles.offerBadges}>
              {headline && (
                <View style={styles.discount}>
                  <Text style={styles.discountText}>{headline}</Text>
                </View>
              )}
              {availability && (
                <View style={[styles.discount, styles.availability]}>
                  <Text style={styles.discountText}>{availability}</Text>
                </View>
              )}
            </View>
          )}
          <TouchableOpacity
            style={styles.businessRow}
            disabled={!offer.venueId}
            activeOpacity={0.8}
            accessibilityRole={offer.venueId ? "button" : undefined}
            accessibilityLabel={
              offer.venueId ? `View ${offer.businessName}` : undefined
            }
            onPress={() =>
              offer.venueId &&
              navigation.navigate("VenueDetails", { venueId: offer.venueId })
            }
          >
            <View style={styles.businessMark}>
              <Text style={styles.businessInitials}>
                {offer.businessName
                  .split(" ")
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((word) => word[0])
                  .join("")
                  .toUpperCase()}
              </Text>
            </View>
            <Text style={styles.business} numberOfLines={2}>
              {offer.businessName}
            </Text>
            {offer.venueId ? (
              <View style={styles.venueLink}>
                <Text style={styles.venueLinkText}>View place</Text>
                <Icon name="chevron-right" size={16} color={colors.amberDeep} />
              </View>
            ) : null}
          </TouchableOpacity>
          <Text accessibilityRole="header" style={styles.title}>
            {offer.title}
          </Text>
          {!!offer.description && (
            <Text style={styles.desc}>{offer.description}</Text>
          )}
          <View style={styles.metaRow}>
            <View style={styles.metaChip}>
              <Icon name="calendar" size={14} color={colors.amberDeep} />
              <Text style={styles.metaChipText}>Till {ends}</Text>
            </View>
            <View style={styles.metaChip}>
              <Icon name="users" size={14} color={colors.amberDeep} />
              <Text style={styles.metaChipText}>
                {offer.walkIn
                  ? "No booking needed"
                  : `${offer.slotCapacity} ${offer.slotCapacity === 1 ? "place" : "places"} per slot`}
              </Text>
            </View>
          </View>

          <View
            style={styles.payCard}
            accessible
            accessibilityLabel={`Price: ${payment.amount}. ${payment.note}`}
          >
            <View style={styles.payIcon}>
              <Icon name="map-pin" size={18} color={colors.amberDeep} />
            </View>
            <View style={styles.payCopy}>
              <Text style={styles.payAmount}>{payment.amount}</Text>
              <Text style={styles.payNote}>{payment.note}</Text>
            </View>
          </View>

          {mine.length > 0 && (
            <View style={styles.mineBox}>
              <Text style={styles.sectionTitle}>
                {mine.length === 1 ? "YOUR BOOKING" : "YOUR BOOKINGS"}
              </Text>
              {mine.map((b) => (
                <View key={b.id} style={styles.mineRow}>
                  <View style={styles.mineIcon}>
                    <Icon
                      name={b.status === "confirmed" ? "check" : "clock"}
                      size={18}
                      color={
                        b.status === "confirmed"
                          ? colors.success
                          : colors.amberDeep
                      }
                    />
                  </View>
                  <View style={styles.mineCopy}>
                    <Text style={styles.mineWhen}>
                      {offer.walkIn
                        ? `Valid till ${formatWhen(b.slot)}`
                        : formatWhen(b.slot)}{" "}
                      · {b.partySize} {b.partySize === 1 ? "person" : "people"}
                    </Text>
                    <Text style={styles.mineStatus}>
                      {b.status === "confirmed"
                        ? offer.priceCents === 0
                          ? "Confirmed · it's free"
                          : offer.priceCents
                            ? `Confirmed · pay ${bookingTotal(offer.priceCents, b.partySize)} at the venue${
                                b.partySize > 1
                                  ? ` (${formatRupees(offer.priceCents!)} × ${b.partySize})`
                                  : ""
                              }`
                            : "Confirmed · pay at the venue"
                        : `Waiting for ${offer.businessName} to confirm${
                            b.holdExpiresAt && !offer.walkIn
                              ? ` · held till ${formatTime(b.holdExpiresAt)}`
                              : ""
                          }`}
                    </Text>
                    <View style={styles.mineActions}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Message ${offer.businessName}`}
                        disabled={messaging !== null}
                        onPress={() => void onMessage(b.id)}
                        activeOpacity={0.8}
                        style={styles.mineMessage}
                      >
                        <Icon
                          name="message-circle"
                          size={15}
                          color={colors.ink}
                        />
                        <Text style={styles.mineMessageText}>
                          {messaging === b.id ? "Opening…" : "Message"}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Cancel booking for ${formatWhen(b.slot)}`}
                        disabled={cancelling !== null}
                        onPress={() => onCancel(b.id)}
                        hitSlop={8}
                      >
                        <Text style={styles.mineCancel}>
                          {cancelling === b.id ? "Cancelling…" : "Cancel"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ))}
              {!offer.walkIn && (
                <Text style={styles.mineNote}>
                  {bookableDays.length
                    ? "One booking per day for this offer. Pick another day below, or cancel to change your time."
                    : "One booking per day for this offer. To change your time, cancel and pick another slot."}
                </Text>
              )}
            </View>
          )}
          {offer.status !== "live" ||
          new Date(offer.endsAt).getTime() <= Date.now() ? (
            <EmptyState
              title="This offer isn't live"
              hint="Check back for the next one."
            />
          ) : offer.walkIn ? (
            mine.length > 0 ? null : (
              <View style={styles.bookBox}>
                <Text style={styles.sectionTitle}>CLAIM THIS OFFER</Text>
                <Text style={styles.note}>
                  {Date.parse(offer.startsAt) > Date.now()
                    ? `Available from ${formatWhen(offer.startsAt)}.`
                    : offer.autoConfirm
                      ? `Claim one before visiting ${offer.businessName}. Your QR pass appears in Activity. Payment is at the venue.`
                      : `Claim one before visiting ${offer.businessName}. They confirm first, then your QR pass appears in Activity. Payment is at the venue.`}
                </Text>
                {remaining != null && (
                  <Text style={styles.mineStatus}>
                    {remaining
                      ? `${remaining} left in total`
                      : data?.claimed
                        ? "Your place is reserved"
                        : "Sold out"}
                  </Text>
                )}
                <Button
                  title={
                    data?.claimed ? "Continue with your claim" : "Claim offer"
                  }
                  onPress={() => void claim()}
                  loading={booking}
                  disabled={
                    (remaining === 0 && !data?.claimed) ||
                    Date.parse(offer.startsAt) > Date.now()
                  }
                />
                {formError ? (
                  <Text style={styles.formError}>{formError}</Text>
                ) : null}
              </View>
            )
          ) : mine.length > 0 && bookableDays.length === 0 ? null : (
            <View style={styles.bookBox}>
              <Text style={styles.sectionTitle}>
                {mine.length ? "BOOK ANOTHER DAY" : "CHOOSE A DAY"}
              </Text>
              {days.length === 0 && (
                <Text style={{ color: colors.textDim }}>
                  No upcoming slots are available.
                </Text>
              )}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.dayStrip}
              >
                {days.map((d) => {
                  const sel = d.key === activeDay?.key;
                  const booked = bookedDays.has(d.key);
                  const open = !booked && d.slots.some((s) => s.seats_left > 0);
                  return (
                    <TouchableOpacity
                      key={d.key}
                      activeOpacity={0.8}
                      disabled={booked}
                      onPress={() => onSelectDay(d.key)}
                      style={[styles.dayPill, sel && styles.dayPillSel]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: sel, disabled: booked }}
                    >
                      <Text style={[styles.dayDow, sel && styles.dayDowSel]}>
                        {d.date.toLocaleDateString("en-US", {
                          weekday: "short",
                        })}
                      </Text>
                      <Text style={[styles.dayNum, sel && styles.dayTextSel]}>
                        {d.date.getDate()}
                      </Text>
                      <Text
                        style={[
                          styles.daySub,
                          sel && styles.dayTextSel,
                          !open && styles.dayFull,
                        ]}
                      >
                        {booked ? "Booked" : open ? "" : "Full"}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <Text style={styles.sectionTitle}>CHOOSE A TIME</Text>
              <View style={styles.slotGrid}>
                {(activeDay?.slots ?? []).map((slot) => {
                  const sel = slot.id === slotId;
                  const out = slot.seats_left < 1;
                  return (
                    <TouchableOpacity
                      key={slot.id}
                      disabled={out}
                      onPress={() => {
                        setSlotId(slot.id);
                        setPartySize(1);
                      }}
                      style={[
                        styles.slotChip,
                        sel && styles.slotChipSel,
                        out && styles.slotChipOut,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: sel, disabled: out }}
                    >
                      <Text
                        style={[
                          styles.slotTime,
                          sel && styles.slotTextSel,
                          out && styles.slotTextOut,
                        ]}
                      >
                        {formatTime(slot.starts_at)}
                      </Text>
                      <Text
                        style={[
                          styles.slotSeats,
                          sel && styles.slotTextSel,
                          out && styles.slotTextOut,
                        ]}
                      >
                        {out ? "Full" : `${slot.seats_left} left`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.sectionTitle}>PEOPLE</Text>
              <View style={styles.stepper}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Fewer people"
                  accessibilityState={{ disabled: partySize <= 1 }}
                  disabled={partySize <= 1}
                  style={[styles.stepBtn, partySize <= 1 && styles.stepOff]}
                  activeOpacity={0.8}
                  onPress={() => setPartySize((v) => Math.max(1, v - 1))}
                >
                  <Icon name="minus" size={18} color={colors.ink} />
                </TouchableOpacity>
                <Text style={styles.stepValue}>{partySize}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="More people"
                  accessibilityState={{ disabled: partySize >= maxParty }}
                  disabled={partySize >= maxParty}
                  style={[
                    styles.stepBtn,
                    styles.stepBtnPlus,
                    partySize >= maxParty && styles.stepOff,
                  ]}
                  activeOpacity={0.8}
                  onPress={() => setPartySize((v) => Math.min(maxParty, v + 1))}
                >
                  <Icon name="plus" size={18} color={colors.onAccent} />
                </TouchableOpacity>
              </View>
              {partyNote ? (
                <Text style={styles.stepNote}>{partyNote}</Text>
              ) : null}
              {formError ? (
                <Text style={styles.formError}>{formError}</Text>
              ) : null}
              <Button
                title={
                  selectedSlot
                    ? `Request ${formatTime(selectedSlot.starts_at)} · ${partySize} ${
                        partySize === 1 ? "person" : "people"
                      }`
                    : "Request this slot"
                }
                disabled={
                  !slotId ||
                  !slots.some(
                    (s) => s.id === slotId && s.seats_left >= partySize,
                  )
                }
                onPress={onBook}
                loading={booking}
                style={styles.bookBtn}
              />
              <Text style={styles.note}>
                Up to {MAX_PARTY_SIZE} people per booking.{" "}
                {offer.autoConfirm
                  ? "Bookings are confirmed instantly."
                  : "Your place is held for up to 30 minutes while the business confirms."}{" "}
                {offer.priceCents === 0
                  ? "This offer is free."
                  : "You pay at the venue, nothing in the app."}
              </Text>
            </View>
          )}
          <View style={styles.safety}>
            <SafetyActions
              target={{
                kind: "offer",
                id: offer.id,
                userId: offer.businessId,
                name: offer.businessName,
              }}
              onReport={() =>
                navigation.navigate("Report", {
                  target: { kind: "offer", id: offer.id, name: offer.title },
                })
              }
              onBlocked={() => navigation.goBack()}
            />
          </View>
        </View>
      </ScrollView>
      <Modal
        visible={posterOpen}
        animationType={reducedMotion ? "none" : "fade"}
        onRequestClose={closePoster}
      >
        <ModalSafeArea style={styles.posterViewer}>
          <View style={styles.posterToolbar}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close offer poster"
              onPress={closePoster}
              style={styles.back}
            >
              <Icon name="x" size={22} color={colors.ink} />
            </TouchableOpacity>
          </View>
          {posterOpen &&
            offer.coverPhotoUrl &&
            (posterFailed ? (
              <View style={styles.posterError}>
                <Text style={styles.posterErrorText}>
                  Couldn’t load the poster.
                </Text>
                <Button title="Retry" onPress={() => setPosterFailed(false)} />
              </View>
            ) : (
              <LoadingImage
                source={{ uri: offer.coverPhotoUrl }}
                fullSize
                resizeMode="contain"
                style={styles.posterImage}
                accessible
                accessibilityLabel={`Poster for ${offer.title}`}
                onError={() => setPosterFailed(true)}
              />
            ))}
        </ModalSafeArea>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl * 2 },
  status: { ...typography.label, color: colors.textDim, marginTop: spacing.xl },
  toolbar: { paddingHorizontal: 16, paddingVertical: 8 },
  hero: { height: 250, backgroundColor: colors.surfaceRaised },
  heroArt: { height: 160, alignItems: "center", justifyContent: "center" },
  posterViewer: { flex: 1, backgroundColor: colors.ink },
  posterToolbar: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: "flex-end",
  },
  posterImage: { flex: 1, backgroundColor: colors.ink },
  posterError: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  posterErrorText: { ...typography.body, color: colors.onAccent },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.94)",
    alignItems: "center",
    justifyContent: "center",
  },
  offerBadges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 12,
  },
  availability: { backgroundColor: colors.surfaceRaised },
  discount: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.amberBright,
  },
  discountText: {
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: 0.4,
    color: colors.onAmber,
    ...weight("800"),
  },
  sheet: {
    paddingHorizontal: 20,
    paddingTop: 22,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.background,
  },
  businessRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  businessMark: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.night,
    alignItems: "center",
    justifyContent: "center",
  },
  businessInitials: {
    fontSize: 14,
    color: colors.amberBright,
    ...weight("800"),
  },
  business: { ...typography.heading, fontSize: 16, color: colors.ink, flex: 1 },
  venueLink: { flexDirection: "row", alignItems: "center", gap: 2 },
  venueLinkText: {
    ...typography.label,
    fontSize: 13,
    color: colors.amberDeep,
    ...weight("700"),
  },
  payCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: spacing.md,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.amberSoft,
  },
  payIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  payCopy: { flex: 1, minWidth: 0, gap: 2 },
  payAmount: { ...typography.heading, fontSize: 17, color: colors.ink },
  payNote: { ...typography.caption, color: colors.textDim },
  title: { ...typography.title, color: colors.ink },
  desc: {
    ...typography.body,
    color: colors.textDim,
    marginTop: spacing.sm,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.surfaceRaised,
  },
  metaChipText: { ...typography.label, fontSize: 12, color: colors.ink },
  safety: {
    marginTop: spacing.xl,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bookBox: { marginTop: spacing.xl },
  sectionTitle: {
    ...typography.label,
    fontSize: 12,
    letterSpacing: 0.8,
    color: colors.faint,
    ...weight("800"),
    marginBottom: 10,
  },
  dayStrip: { gap: spacing.sm, paddingBottom: spacing.md },
  dayPill: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 64,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  dayPillSel: { backgroundColor: colors.night, borderColor: colors.night },
  dayDow: { ...typography.caption, color: colors.textDim },
  dayNum: { ...typography.title, color: colors.text },
  daySub: { ...typography.caption, color: colors.textFaint, minHeight: 14 },
  dayTextSel: { color: colors.onAccent },
  dayDowSel: { color: colors.amberBright },
  dayFull: { color: colors.textFaint },
  slotGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  slotChip: {
    minWidth: "30%",
    flexGrow: 1,
    alignItems: "center",
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  slotChipSel: {
    backgroundColor: colors.amberBright,
    borderColor: colors.amberBright,
  },
  slotChipOut: { opacity: 0.45 },
  slotTime: { ...typography.body, ...weight("600"), color: colors.text },
  slotSeats: { ...typography.caption, color: colors.textDim },
  slotTextSel: { color: colors.onAmber },
  slotTextOut: { color: colors.textFaint },
  row: { flexDirection: "row", gap: spacing.md },
  half: { flex: 1 },
  fieldLabel: {
    ...typography.label,
    color: colors.textDim,
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  stepBtn: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnPlus: { backgroundColor: colors.night, borderColor: colors.night },
  stepOff: { opacity: 0.35 },
  stepNote: { ...typography.caption, color: colors.textDim, marginTop: 8 },
  stepText: { ...typography.title, color: colors.text },
  stepValue: {
    ...typography.title,
    color: colors.text,
    minWidth: 36,
    textAlign: "center",
  },
  formError: {
    ...typography.body,
    color: colors.red,
    marginVertical: spacing.sm,
  },
  bookBtn: { marginTop: spacing.lg },
  note: {
    ...typography.caption,
    color: colors.textFaint,
    marginTop: spacing.md,
    textAlign: "center",
  },
  mineBox: { marginTop: spacing.xl },
  mineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    marginBottom: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  mineIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.amberSoft,
  },
  mineCopy: { flex: 1, minWidth: 0, gap: 2 },
  mineWhen: { ...typography.body, color: colors.text, ...weight("700") },
  mineStatus: { ...typography.caption, color: colors.textDim },
  mineActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: 8,
  },
  mineMessage: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  mineMessageText: { ...typography.label, color: colors.ink, ...weight("700") },
  mineCancel: { ...typography.label, color: colors.red, ...weight("700") },
  mineNote: { ...typography.caption, color: colors.textDim, marginTop: 4 },
});
