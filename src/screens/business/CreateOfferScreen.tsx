import { gymOfferCategory } from "../../utils/offerDiscovery";
import { LoadingState } from "../../components/LoadingState";
import { getMyBusinessVenue } from "../../services/verification";
import { BusinessVenueState } from "../../utils/businessVenue";
import { Alert } from "../../services/appAlert";
import { DateSheet, TimeSheet } from "../../components/DateTimeSheets";
import {
  FormSection,
  SlotFields,
  SpotlightToggle,
  AutoConfirmToggle,
  OfferModePicker,
  WalkInOfferFields,
} from "../../components/OfferFields";
import React, { useCallback, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { PageHeading } from "../../components/PageHeading";
import { Screen } from "../../components/Screen";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { EmptyState } from "../../components/EmptyState";
import { colors, typography, spacing, surfaces } from "../../theme";
import { useAuth } from "../../store/AuthContext";
import {
  createDraft,
  publishOffer,
  updateOffer,
  NewOfferInput,
} from "../../services/offers";
import { validateOfferInput } from "../../utils/validation";
import { pickOfferPhoto, uploadPhoto } from "../../services/photos";
import { BusinessTabNav } from "../../navigation/types";

type Props = {
  navigation: BusinessTabNav;
};

const pad = (n: number) => String(n).padStart(2, "0");
const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtTime = (d: Date) => {
  const h = d.getHours();
  const p = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(d.getMinutes())} ${p}`;
};

function DateTimeField({
  label,
  value,
  placeholder,
  onPress,
}: {
  label: string;
  value: string | null;
  placeholder: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.half}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        style={styles.pickerBox}
        activeOpacity={0.8}
        onPress={onPress}
      >
        <Text style={[styles.pickerText, !value && styles.pickerPlaceholder]}>
          {value ?? placeholder}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

/**
 * Create an offer: save as draft, then publish. Publishing is gated
 * server-side — only verified businesses go live.
 */
export function CreateOfferScreen({ navigation }: Props) {
  const { profile } = useAuth();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [discount, setDiscount] = useState("");
  const [price, setPrice] = useState("");
  const [startsAtDate, setStartsAtDate] = useState<Date | null>(null);
  const [endsAtDate, setEndsAtDate] = useState<Date | null>(null);
  const [picker, setPicker] = useState<{
    field: "startsAt" | "endsAt";
    mode: "date" | "time";
  } | null>(null);
  const [capacity, setCapacity] = useState("10");
  const [duration, setDuration] = useState("60");
  // One shared calendar per offer; businesses no longer name a staff member.
  const [resource, setResource] = useState("Main");
  const [coverPhotoUrl, setCoverPhotoUrl] = useState<string | null>(null);
  const [isSpotlight, setIsSpotlight] = useState(false);
  const [totalAvailable, setTotalAvailable] = useState("");
  const [pricePerYear, setPricePerYear] = useState(false);
  const [noTimeSlots, setNoTimeSlots] = useState(true);
  const [autoConfirm, setAutoConfirm] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const draftId = useRef<string | undefined>(undefined);
  const savingLock = useRef(false);
  const coverLock = useRef(false);

  const [venueState, setVenueState] = useState<BusinessVenueState | null>(null);
  const gym =
    gymOfferCategory(profile?.businessDetails.category) ||
    gymOfferCategory(venueState?.venue?.category);
  const walkIn = gym || noTimeSlots;
  const [venueError, setVenueError] = useState("");
  const verified = profile?.verificationStatus === "verified";
  const loadVenue = useCallback(async () => {
    setVenueState(null);
    setVenueError("");
    try {
      setVenueState(await getMyBusinessVenue());
    } catch (e) {
      setVenueError(
        e instanceof Error ? e.message : "Could not load your venue.",
      );
    }
  }, [profile?.id]);
  useFocusEffect(
    useCallback(() => {
      void loadVenue();
    }, [loadVenue]),
  );
  useFocusEffect(
    useCallback(() => {
      if (
        profile &&
        (!verified || (venueState !== null && !venueState.venue))
      ) {
        // Programmatic/deep-link entry must respect the same gate as a tab tap.
        // Leave Dashboard underneath so Back never re-enters a redirect loop.
        navigation.navigate("Dashboard");
        navigation.navigate("BusinessVerification");
      }
    }, [profile?.id, verified, venueState, navigation]),
  );

  if (!profile) {
    return (
      <Screen keyboard>
        <EmptyState
          title="Sign in required"
          hint="Log in as a business to create offers."
        />
      </Screen>
    );
  }

  if (verified && !venueState && !venueError)
    return (
      <Screen>
        <LoadingState label="Loading your approved venue…" layout="compact" />
      </Screen>
    );
  if (venueError)
    return (
      <Screen>
        <EmptyState title="Could not load your venue" hint={venueError} />
        <Button title="Try again" onPress={() => void loadVenue()} />
      </Screen>
    );
  if (!verified || !venueState?.venue) {
    return (
      <Screen>
        <EmptyState
          title="Verify your business first"
          hint="Submit your business and venue location for review before creating an offer."
        />
        <Button
          title="Business verification"
          onPress={() => navigation.navigate("BusinessVerification")}
        />
      </Screen>
    );
  }

  const buildInput = (): NewOfferInput | null => {
    setFormError("");
    if (!startsAtDate || !endsAtDate) {
      setFormError("Pick a start and end for the offer.");
      return null;
    }
    const startsAt = new Date(startsAtDate);
    const endsAt = new Date(endsAtDate);
    if (walkIn) {
      startsAt.setHours(0, 0, 0, 0);
      endsAt.setHours(23, 59, 59, 999);
    }
    const discountPct = discount.trim() ? Number(discount.trim()) : undefined;
    const priceCents = price.trim()
      ? Math.round(Number(price.trim()) * 100)
      : undefined;
    const input: NewOfferInput = {
      title,
      description,
      discountPct,
      priceCents,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      walkIn,
      maxRedemptions: walkIn && totalAvailable ? Number(totalAvailable) : null,
      pricePerYear: walkIn && pricePerYear,
      slotCapacity: walkIn ? 1 : Number(capacity),
      slotMinutes: walkIn ? 15 : Number(duration),
      resourceKey: walkIn ? "Main" : resource.trim(),
      coverPhotoUrl,
      isSpotlight,
      autoConfirm: !walkIn && autoConfirm,
    };
    const err = validateOfferInput(input);
    if (err) {
      setFormError(err);
      return null;
    }
    return input;
  };

  const persist = async (input: NewOfferInput) => {
    if (draftId.current) return updateOffer(draftId.current, input);
    const draft = await createDraft(profile.id, input);
    draftId.current = draft.id;
    return draft;
  };
  const save = async (publish: boolean) => {
    if (savingLock.current) return;
    const input = buildInput();
    if (!input) return;
    savingLock.current = true;
    setSaving(true);
    try {
      const draft = await persist(input);
      if (publish) await publishOffer(draft.id);
      draftId.current = undefined;
      setTitle("");
      setDescription("");
      setDiscount("");
      setPrice("");
      setStartsAtDate(null);
      setEndsAtDate(null);
      setCapacity("10");
      setAutoConfirm(false);
      setDuration("60");
      setNoTimeSlots(true);
      setTotalAvailable("");
      setPricePerYear(false);
      navigation.navigate("Dashboard");
    } catch (e) {
      const reason = (e instanceof Error ? e.message : "Please retry.").trim();
      setFormError(
        (/[.!?]$/.test(reason) ? reason : `${reason}.`) +
          (publish && draftId.current
            ? " Your draft is saved; retry here or open My offers."
            : ""),
      );
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  };

  const applyPicked = (d: Date) => {
    if (!picker) return;
    if (picker.field === "startsAt") setStartsAtDate(d);
    else setEndsAtDate(d);
  };

  return (
    <Screen keyboard>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <PageHeading
          greeting="Give people a reason to visit"
          title="New offer"
        />

        <OfferModePicker walkIn={walkIn} onChange={setNoTimeSlots} gym={gym} />
        {walkIn && (
          <WalkInOfferFields
            quantity={totalAvailable}
            onQuantity={setTotalAvailable}
            annual={pricePerYear}
            onAnnual={setPricePerYear}
          />
        )}
        <FormSection
          title="Venue"
          hint="Filled automatically from your approved business location."
        >
          <Text style={styles.header}>{venueState.venue.name}</Text>
          <Text style={styles.fieldLabel}>
            {venueState.venue.address || venueState.venue.area}
          </Text>
        </FormSection>
        <FormSection title="About the offer">
          <Input
            label="Title"
            placeholder="A fresh haircut, just around the corner"
            value={title}
            onChangeText={setTitle}
          />
          <Input
            label="Description"
            placeholder="What's included, fine print, how to redeem"
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            style={styles.multiline}
          />
          <Text style={styles.label}>Cover photo</Text>
          <TouchableOpacity
            onPress={async () => {
              if (coverLock.current) return;
              coverLock.current = true;
              setUploadingCover(true);
              try {
                const uri = await pickOfferPhoto();
                if (!uri) return;
                const url = await uploadPhoto(profile.id, uri, "offers");
                setCoverPhotoUrl(url);
              } catch (e) {
                Alert.alert(
                  "Could not upload",
                  e instanceof Error ? e.message : "Try again.",
                );
              } finally {
                coverLock.current = false;
                setUploadingCover(false);
              }
            }}
            style={styles.coverPicker}
            disabled={uploadingCover}
          >
            {coverPhotoUrl ? (
              <Image
                source={{ uri: coverPhotoUrl }}
                style={styles.coverPreview}
              />
            ) : (
              <Text style={styles.coverPlaceholder}>
                {uploadingCover ? "Uploading…" : "+ Add cover photo"}
              </Text>
            )}
          </TouchableOpacity>
          {coverPhotoUrl && (
            <TouchableOpacity onPress={() => setCoverPhotoUrl(null)}>
              <Text style={styles.removeCover}>Remove photo</Text>
            </TouchableOpacity>
          )}
        </FormSection>
        <FormSection
          title="The deal"
          hint="Add a discount, a price, or both. Customers pay you at the venue; Nearry doesn't take payment. With a discount, enter the price after it."
        >
          <View style={styles.row}>
            <View style={styles.half}>
              <Input
                label="Discount (%)"
                placeholder="20"
                value={discount}
                onChangeText={(t: string) =>
                  setDiscount(t.replace(/[^0-9]/g, ""))
                }
                keyboardType="number-pad"
              />
            </View>
            <View style={styles.half}>
              <Input
                label={
                  walkIn && pricePerYear
                    ? "Price per year (₹)"
                    : "Price per person (₹)"
                }
                placeholder="499"
                value={price}
                onChangeText={(t: string) =>
                  setPrice(t.replace(/[^0-9.]/g, ""))
                }
                keyboardType="decimal-pad"
              />
            </View>
          </View>
          <SpotlightToggle value={isSpotlight} onChange={setIsSpotlight} />
        </FormSection>
        <FormSection
          title={walkIn ? "Offer validity" : "When people can book"}
          hint={
            walkIn
              ? "Choose when customers can use the offer at your venue."
              : "Slots are created between the start and the end."
          }
        >
          <View style={styles.row}>
            <DateTimeField
              label="Start date"
              value={startsAtDate ? fmtDate(startsAtDate) : null}
              placeholder="Pick date"
              onPress={() => setPicker({ field: "startsAt", mode: "date" })}
            />
            {!walkIn && (
              <DateTimeField
                label="Start time"
                value={startsAtDate ? fmtTime(startsAtDate) : null}
                placeholder="Pick time"
                onPress={() => setPicker({ field: "startsAt", mode: "time" })}
              />
            )}
          </View>
          <View style={styles.row}>
            <DateTimeField
              label="End date"
              value={endsAtDate ? fmtDate(endsAtDate) : null}
              placeholder="Pick date"
              onPress={() => setPicker({ field: "endsAt", mode: "date" })}
            />
            {!walkIn && (
              <DateTimeField
                label="End time"
                value={endsAtDate ? fmtTime(endsAtDate) : null}
                placeholder="Pick time"
                onPress={() => setPicker({ field: "endsAt", mode: "time" })}
              />
            )}
          </View>
        </FormSection>
        {picker?.mode === "date" && (
          <DateSheet
            visible
            value={picker.field === "startsAt" ? startsAtDate : endsAtDate}
            onPick={(d) => {
              applyPicked(d);
              setPicker(null);
            }}
            onClose={() => setPicker(null)}
          />
        )}
        {picker?.mode === "time" && (
          <TimeSheet
            visible
            value={picker.field === "startsAt" ? startsAtDate : endsAtDate}
            onPick={applyPicked}
            onClose={() => setPicker(null)}
          />
        )}
        {!walkIn && (
          <FormSection title="Booking slots">
            <Input
              label="Court or service name"
              value={resource}
              onChangeText={setResource}
              placeholder="Main, Court 1, or a separate service"
              maxLength={80}
            />
            <Text style={{ ...typography.caption, color: colors.textDim }}>
              Offers with the same court or room name share it, so a booking on
              one blocks the others at that time. Leave it as Main if this offer
              doesn't share space.
            </Text>
            <SlotFields
              capacity={capacity}
              onCapacity={setCapacity}
              minutes={duration}
              onMinutes={setDuration}
            />
            <AutoConfirmToggle value={autoConfirm} onChange={setAutoConfirm} />
          </FormSection>
        )}
        {formError ? <Text style={styles.formError}>{formError}</Text> : null}
        <Button
          title="Save draft"
          variant="secondary"
          onPress={() => void save(false)}
          loading={saving}
          style={styles.btn}
        />
        <Button
          title="Publish now"
          onPress={() => void save(true)}
          loading={saving}
          disabled={!verified}
          style={styles.btn}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl },
  header: { ...typography.title, color: colors.text, marginTop: spacing.sm },
  statusRow: {
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    alignItems: "flex-start",
  },
  multiline: { height: 110, textAlignVertical: "top", paddingTop: spacing.md },
  label: { ...typography.label, color: colors.text, marginBottom: spacing.sm },
  coverPicker: {
    ...surfaces.field,
    height: 160,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    marginBottom: spacing.sm,
  },
  coverPreview: { width: "100%", height: "100%" },
  coverPlaceholder: { ...typography.label, color: colors.accent },
  removeCover: {
    ...typography.caption,
    color: colors.textDim,
    marginBottom: spacing.md,
  },
  spotlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginVertical: spacing.md,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  checkmark: { color: colors.onAccent, fontSize: 14, lineHeight: 18 },
  spotlightLabel: { ...typography.body, color: colors.text, flex: 1 },
  row: { flexDirection: "row", gap: spacing.md },
  half: { flex: 1 },
  fieldLabel: {
    ...typography.label,
    color: colors.textDim,
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  pickerBox: {
    ...surfaces.field,
    height: 52,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  pickerText: { color: colors.text, fontSize: 15 },
  pickerPlaceholder: { color: colors.textFaint },
  formError: {
    ...typography.body,
    color: colors.red,
    marginVertical: spacing.sm,
  },
  btn: { marginTop: spacing.md },
  note: {
    ...typography.caption,
    color: colors.textDim,
    marginTop: spacing.lg,
    textAlign: "center",
  },
});
