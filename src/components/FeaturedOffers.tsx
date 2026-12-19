import React, { useEffect, useRef, useState } from "react";
import { useMyOfferStatus } from "../store/MyRequestsContext";
import {
  AccessibilityInfo,
  Platform,
  Animated,
  Easing,
  AppState,
  View,
  Text,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from "react-native";
import { Offer } from "../services/mappers";
import { colors, typography, weight } from "../theme";
import {
  discoverOffers,
  offerAvailabilityLabel,
  spotlightOffers,
} from "../utils/offerDiscovery";
import { activityArtwork } from "../utils/activityArtwork";
import { CardLocation } from "./CardLocation";
import { useCardDistance } from "../store/CardDistanceContext";
import type { DistanceOrigin } from "../utils/cardDistance";
import { MotionPressable, PopView } from "./Motion";
import { LoadingImage } from "./LoadingImage";
import { ActivityArt } from "./ActivityArt";
import { offerPriceLabel } from "../utils/offerPrice";
import { Icon } from "./Icon";
import { useIsFocused } from "@react-navigation/native";
import { useReducedMotion } from "../store/MotionContext";
import {
  AUTOPLAY_INTERVAL_MS,
  AUTOPLAY_RESUME_MS,
  nextSlide,
  shouldAutoAdvance,
} from "../utils/carousel";

function offerHeadline(offer: Offer) {
  return offer.discountPct != null && offer.discountPct > 0
    ? `${offer.discountPct}% OFF`
    : offer.priceCents === 0
      ? "FREE"
      : offerPriceLabel(offer.priceCents, offer.pricePerYear);
}

function OfferSlide({
  offer,
  width,
  distanceKm,
  distanceOrigin,
  onPress,
}: {
  offer: Offer;
  width: number;
  distanceKm?: number;
  distanceOrigin?: DistanceOrigin;
  onPress: () => void;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [offer.coverPhotoUrl]);
  const headline = offerHeadline(offer);
  const availability = offerAvailabilityLabel(offer);
  const mine = useMyOfferStatus(offer.id);
  const ends = new Date(offer.endsAt).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
  const distance = useCardDistance(offer.venueId, undefined, {
    km: distanceKm,
    origin: distanceOrigin,
  });
  const price = offerPriceLabel(offer.priceCents, offer.pricePerYear);
  return (
    <MotionPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[
        headline,
        availability,
        offer.title,
        offer.businessName,
        price && price.toUpperCase() !== headline?.toUpperCase() ? price : null,
        distance.label,
        `Till ${ends}`,
        mine === "booked"
          ? "You've booked this"
          : mine === "requested"
            ? "Booking requested"
            : null,
        "View offer",
      ]
        .filter(Boolean)
        .join(". ")}
      style={[styles.slide, { width }]}
    >
      <View style={styles.cover}>
        {offer.coverPhotoUrl && !failed ? (
          <LoadingImage
            source={{ uri: offer.coverPhotoUrl }}
            style={StyleSheet.absoluteFillObject}
            resizeMode="contain"
            onError={() => setFailed(true)}
          />
        ) : (
          <ActivityArt
            artwork={activityArtwork({
              title: offer.title,
              description: `${offer.description} ${offer.businessName}`,
            })}
            size={96}
          />
        )}
      </View>
      <View style={styles.panel}>
        <View style={styles.offerTags}>
          {!!headline && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{headline}</Text>
            </View>
          )}
          {!!availability && (
            <View style={[styles.badge, styles.availability]}>
              <Text style={styles.badgeText}>{availability}</Text>
            </View>
          )}
          {!!price && price.toUpperCase() !== headline?.toUpperCase() && (
            <Text style={styles.price}>{price}</Text>
          )}
        </View>
        <Text style={styles.offerTitle}>{offer.title}</Text>
        {!!offer.businessName && (
          <Text style={styles.business}>{offer.businessName}</Text>
        )}
      </View>
      <View style={styles.footer}>
        <View style={styles.footerMeta}>
          <CardLocation distance={distance.label} />
          <Text style={styles.expiry}>Until {ends}</Text>
        </View>
        <PopView trigger={mine}>
          <View
            style={[
              styles.claim,
              mine === "requested" && styles.claimWaiting,
              mine === "booked" && styles.claimBooked,
            ]}
          >
            {mine && (
              <Icon
                name={mine === "booked" ? "check" : "clock"}
                size={14}
                color={mine === "booked" ? colors.success : colors.textDim}
              />
            )}
            <Text
              style={[
                styles.claimText,
                mine === "requested" && styles.claimTextWaiting,
                mine === "booked" && styles.claimTextBooked,
              ]}
            >
              {mine === "booked"
                ? "Booked"
                : mine === "requested"
                  ? "Requested"
                  : offer.walkIn
                    ? "View offer"
                    : "Claim"}
            </Text>
          </View>
        </PopView>
      </View>
    </MotionPressable>
  );
}

/** A page dot that stretches smoothly when it becomes the current slide. */
function Dot({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  const grow = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) grow.setValue(active ? 1 : 0);
    else
      Animated.timing(grow, {
        toValue: active ? 1 : 0,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
  }, [active, reduced, grow]);
  return (
    <Animated.View
      style={[
        styles.dot,
        {
          width: grow.interpolate({ inputRange: [0, 1], outputRange: [6, 20] }),
          backgroundColor: grow.interpolate({
            inputRange: [0, 1],
            outputRange: ["#D1D5DB", colors.ink],
          }),
        },
      ]}
    />
  );
}

/**
 * Spotlighted offers as a swipeable photo carousel; "View all" opens every
 * live offer. Category filtering happens on Home.
 */
export function FeaturedOffers({
  offers,
  distances,
  distanceOrigin,
  onOpen,
  onViewAll,
  now = new Date(),
}: {
  offers: Offer[];
  distances?: ReadonlyMap<string, number | undefined>;
  distanceOrigin?: DistanceOrigin;
  onOpen: (id: string) => void;
  onViewAll: () => void;
  now?: Date;
}) {
  const { width, fontScale } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const [railWidth, setRailWidth] = useState(0);
  const rail = useRef<ScrollView>(null);
  const matches = discoverOffers(offers, "all", now);
  const items = spotlightOffers(offers, now);
  const availableWidth = railWidth || width - 32;
  const slideWidth = Math.round(
    items.length === 1
      ? availableWidth
      : Math.min(380, availableWidth - (fontScale > 1.3 ? 0 : 26)),
  );
  const step = slideWidth + 14;
  useEffect(() => {
    setPage(0);
    rail.current?.scrollTo({ x: 0, animated: false });
  }, [items.length, slideWidth]);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) =>
    setPage(
      Math.min(
        items.length - 1,
        Math.max(0, Math.round(event.nativeEvent.contentOffset.x / step)),
      ),
    );

  // Autoplay: move to the next offer every few seconds, in a loop. A touch or
  // swipe pauses it for a while; it stays still with reduced motion, a screen
  // reader, or when the screen or app isn't in front.
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const [screenReader, setScreenReader] = useState(false);
  const [appActive, setAppActive] = useState(true);
  const pausedUntil = useRef(0);
  const pageRef = useRef(0);
  pageRef.current = page;
  useEffect(() => {
    let alive = true;
    // The web always reports a screen reader (it can't detect one), so only
    // phones use this check; reduced motion still applies everywhere.
    if (Platform.OS !== "web")
      void AccessibilityInfo.isScreenReaderEnabled()
        .then((on) => alive && setScreenReader(on))
        .catch(() => {});
    const reader = AccessibilityInfo.addEventListener(
      "screenReaderChanged",
      (on: boolean) => Platform.OS !== "web" && setScreenReader(on),
    );
    const app = AppState.addEventListener("change", (state) =>
      setAppActive(state === "active"),
    );
    return () => {
      alive = false;
      reader.remove();
      app.remove();
    };
  }, []);
  const pause = () => {
    pausedUntil.current = Date.now() + AUTOPLAY_RESUME_MS;
  };
  useEffect(() => {
    const state = {
      count: items.length,
      reduced,
      screenReader,
      focused,
      active: appActive,
    };
    if (!shouldAutoAdvance({ ...state, pausedUntil: 0, now: 0 })) return;
    const timer = setInterval(() => {
      if (
        !shouldAutoAdvance({
          ...state,
          pausedUntil: pausedUntil.current,
          now: Date.now(),
        })
      )
        return;
      const next = nextSlide(pageRef.current, items.length);
      rail.current?.scrollTo({ x: next * step, animated: true });
      setPage(next);
    }, AUTOPLAY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [items.length, reduced, screenReader, focused, appActive, step]);
  return (
    <View
      style={styles.section}
      onLayout={(event) => setRailWidth(event.nativeEvent.layout.width)}
    >
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>
          Offers nearby
        </Text>
        {matches.length > 0 && (
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={`View all ${matches.length} offers nearby`}
            onPress={onViewAll}
            style={styles.seeAll}
          >
            <Text style={styles.seeAllText}>View all</Text>
            <View style={styles.countPill}>
              <Text style={styles.countText}>{matches.length}</Text>
            </View>
            <Icon name="chevron-right" size={16} color={colors.ink} />
          </MotionPressable>
        )}
      </View>
      {items.length ? (
        <>
          <ScrollView
            ref={rail}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[
              styles.rail,
              items.length === 1 && styles.singleSlideRail,
            ]}
            scrollEnabled={items.length > 1}
            decelerationRate="fast"
            snapToInterval={step}
            onScroll={onScroll}
            scrollEventThrottle={32}
            onTouchStart={pause}
            onScrollBeginDrag={pause}
            onScrollEndDrag={pause}
          >
            {items.map((offer) => (
              <OfferSlide
                key={offer.id}
                offer={offer}
                width={slideWidth}
                distanceKm={
                  offer.venueId ? distances?.get(offer.venueId) : undefined
                }
                distanceOrigin={distanceOrigin}
                onPress={() => onOpen(offer.id)}
              />
            ))}
          </ScrollView>
          {items.length > 1 && (
            <View
              style={styles.dots}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
            >
              {items.map((offer, index) => (
                <Dot key={offer.id} active={index === page} />
              ))}
            </View>
          )}
        </>
      ) : matches.length ? (
        // Nothing spotlighted: a slim card still leads to every offer.
        <MotionPressable
          accessibilityRole="button"
          accessibilityLabel={`View all ${matches.length} offers nearby`}
          onPress={onViewAll}
          style={styles.empty}
        >
          <Icon name="tag" size={18} color={colors.amberDeep} />
          <Text style={styles.emptyText}>
            {matches.length} {matches.length === 1 ? "offer" : "offers"} from
            local businesses
          </Text>
          <Icon name="chevron-right" size={18} color={colors.ink} />
        </MotionPressable>
      ) : (
        <View style={styles.empty}>
          <Icon name="tag" size={18} />
          <Text style={styles.emptyText}>
            {offers.length
              ? "No offers in this category yet."
              : "No local offers right now. Check back soon."}
          </Text>
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  section: { marginTop: 18, marginBottom: 20 },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 10,
  },
  title: {
    ...typography.heading,
    fontSize: 20,
    lineHeight: 26,
    ...weight("800"),
    color: colors.ink,
    flexShrink: 1,
  },
  seeAll: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  seeAllText: {
    ...typography.bodySmall,
    fontSize: 14,
    ...weight("700"),
    color: colors.ink,
  },
  countPill: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.amberSoft,
  },
  countText: { fontSize: 12, ...weight("800"), color: colors.amberDeep },
  rail: { gap: 14, paddingRight: 16 },
  singleSlideRail: { paddingRight: 0 },
  slide: {
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cover: {
    height: 144,
    backgroundColor: colors.surfaceRaised,
    alignItems: "center",
    justifyContent: "center",
  },
  panel: { flex: 1, padding: 14, gap: 4 },
  offerTags: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginBottom: 3,
  },
  badge: {
    maxWidth: "100%",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: colors.amberSoft,
  },
  availability: { backgroundColor: colors.surfaceRaised },
  badgeText: {
    ...typography.caption,
    color: colors.ink,
    ...weight("800"),
  },
  price: { ...typography.caption, color: colors.ink, ...weight("700") },
  offerTitle: {
    ...typography.heading,
    fontSize: 19,
    lineHeight: 24,
    color: colors.ink,
    ...weight("800"),
  },
  business: { ...typography.bodySmall, color: colors.textDim },
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerMeta: { flexGrow: 1, flexShrink: 1, flexBasis: 125, gap: 2 },
  expiry: { ...typography.caption, color: colors.textDim },
  claim: {
    minHeight: 36,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: colors.night,
    alignItems: "center",
    justifyContent: "center",
  },
  claimWaiting: {
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 12,
    backgroundColor: colors.surfaceRaised,
  },
  claimBooked: {
    flexDirection: "row",
    gap: 5,
    paddingHorizontal: 12,
    backgroundColor: colors.successSoft,
  },
  claimTextWaiting: { color: colors.textDim },
  claimTextBooked: { color: colors.success },
  claimText: {
    ...typography.label,
    color: colors.onAccent,
    ...weight("700"),
  },
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#D1D5DB" },
  dotActive: { width: 20, backgroundColor: colors.ink },
  empty: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 15,
    backgroundColor: colors.surface,
    borderRadius: 16,
  },
  emptyText: { ...typography.bodySmall, color: colors.textDim, flex: 1 },
});
