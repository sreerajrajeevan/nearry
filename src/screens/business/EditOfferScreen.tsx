import { getMyBusinessVenue } from "../../services/verification";
import { gymOfferCategory } from "../../utils/offerDiscovery";
import { Alert } from "../../services/appAlert";
import { BackButton } from "../../components/BackButton";
import { PageHeading } from "../../components/PageHeading";
import { LoadingState } from "../../components/LoadingState";
import { DateSheet, TimeSheet } from "../../components/DateTimeSheets";
import {
  FormSection,
  SlotFields,
  SpotlightToggle,
  AutoConfirmToggle,
  OfferModePicker,
  WalkInOfferFields,
} from "../../components/OfferFields";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
} from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Screen } from "../../components/Screen";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { EmptyState } from "../../components/EmptyState";
import { colors, typography, spacing, surfaces } from "../../theme";
import { BusinessStackParamList } from "../../navigation/types";
import { getOffer, updateOffer, publishOffer } from "../../services/offers";
import { useAuth } from "../../store/AuthContext";
import { Offer } from "../../services/mappers";
import { pickOfferPhoto, uploadPhoto } from "../../services/photos";
import {
  validateOfferInput,
  validateLiveOfferPatch,
} from "../../utils/validation";

type Props = NativeStackScreenProps<BusinessStackParamList, "EditOffer">;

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

/** Edit a draft (all fields) or a live offer (title, description, price only). */
export function EditOfferScreen({ route, navigation }: Props) {
  const { offerId } = route.params;
  const { profile, demoMode } = useAuth();
  const profileGym = gymOfferCategory(profile?.businessDetails.category);
  const [gym, setGym] = useState(profileGym);
  const request = useRef(0);
  const savingLock = useRef(false);
  const coverLock = useRef(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [discount, setDiscount] = useState("");
  const [price, setPrice] = useState("");
  const [startsAtDate, setStartsAtDate] = useState<Date | null>(null);
  const [endsAtDate, setEndsAtDate] = useState<Date | null>(null);
  const [capacity, setCapacity] = useState("10");
  const [duration, setDuration] = useState("60");
  const [resource, setResource] = useState("Main");
  const [coverPhotoUrl, setCoverPhotoUrl] = useState<string | null>(null);
  const [isSpotlight, setIsSpotlight] = useState(false);
  const [totalAvailable, setTotalAvailable] = useState("");
  const [pricePerYear, setPricePerYear] = useState(false);
  const [walkIn, setWalkIn] = useState(false);
  const [autoConfirm, setAutoConfirm] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [picker, setPicker] = useState<{
    field: "startsAt" | "endsAt";
    mode: "date" | "time";
  } | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const ticket = ++request.current;
    setState("loading");
    try {
      const [o, venue] = await Promise.all([
        getOffer(offerId),
        getMyBusinessVenue(),
      ]);
      const gymOffer = profileGym || gymOfferCategory(venue.venue?.category);
      if (ticket !== request.current) return;
      if (
        o &&
        o.businessId !== profile?.id &&
        !(demoMode && o.businessId === "b1")
      )
        throw new Error("Not your offer.");
      if (
        !o ||
        (o.status !== "draft" && o.status !== "live") ||
        (o.status === "live" && new Date(o.endsAt).getTime() <= Date.now())
      )
        throw new Error("This offer can't be edited.");
      setOffer(o);
      setGym(gymOffer);
      setTitle(o.title);
      setDescription(o.description);
      setDiscount(
        typeof o.discountPct === "number" ? String(o.discountPct) : "",
      );
      setPrice(
        typeof o.priceCents === "number" ? String(o.priceCents / 100) : "",
      );
      setStartsAtDate(new Date(o.startsAt));
      setEndsAtDate(new Date(o.endsAt));
      setCapacity(String(o.slotCapacity));
      setDuration(String(o.slotMinutes ?? 60));
      setResource(o.resourceKey ?? "Main");
      setCoverPhotoUrl(o.coverPhotoUrl ?? null);
      setIsSpotlight(o.isSpotlight ?? false);
      setWalkIn((gymOffer && o.status === "draft") || (o.walkIn ?? false));
      setTotalAvailable(o.maxRedemptions?.toString() ?? "");
      setPricePerYear(o.pricePerYear ?? false);
      setAutoConfirm(o.autoConfirm ?? false);
      setState("ready");
    } catch (e) {
      if (ticket === request.current) setState("error");
    }
  }, [offerId, profile?.id, demoMode, profileGym]);

  useEffect(() => {
    void load();
    return () => {
      ++request.current;
    };
  }, [load]);

  if (state === "loading") {
    return (
      <Screen>
        <LoadingState label="Getting your offer ready…" layout="detail" />
      </Screen>
    );
  }
  if (state === "error" || !offer) {
    return (
      <Screen>
        <EmptyState
          title="Couldn't load this offer"
          hint="It may have been deleted."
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

  const isLive = offer.status === "live";

  const buildPatch = () => {
    const patch: {
      title: string;
      description: string;
      discountPct?: number | null;
      priceCents?: number | null;
      startsAt?: string;
      endsAt?: string;
      slotCapacity?: number;
      slotMinutes?: number;
      resourceKey?: string;
      coverPhotoUrl?: string | null;
      isSpotlight?: boolean;
      autoConfirm?: boolean;
      walkIn?: boolean;
      maxRedemptions?: number | null;
      pricePerYear?: boolean;
    } = {
      title: title.trim(),
      description: description.trim(),
      coverPhotoUrl,
      isSpotlight,
      autoConfirm: !walkIn && autoConfirm,
    };
    // Empty + previously set → null (clear). Empty + never set → skip.
    const d = discount.trim();
    patch.discountPct = d
      ? Number(d)
      : typeof offer.discountPct === "number"
        ? null
        : undefined;
    const pr = price.trim();
    patch.priceCents = pr
      ? Math.round(Number(pr) * 100)
      : typeof offer.priceCents === "number"
        ? null
        : undefined;
    if (!isLive) {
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
      patch.startsAt = startsAt.toISOString();
      patch.endsAt = endsAt.toISOString();
      patch.walkIn = walkIn;
      if (walkIn || offer.walkIn) {
        patch.maxRedemptions =
          walkIn && totalAvailable ? Number(totalAvailable) : null;
        patch.pricePerYear = walkIn && pricePerYear;
      }
      patch.slotCapacity = walkIn ? 1 : Number(capacity) || 10;
      patch.slotMinutes = walkIn ? 15 : Number(duration) || 60;
      patch.resourceKey = walkIn ? "Main" : resource.trim() || "Main";
    }
    const err = isLive
      ? validateLiveOfferPatch({
          title: patch.title,
          description: patch.description,
          discountPct: patch.discountPct,
          priceCents: patch.priceCents,
        })
      : validateOfferInput({
          title: patch.title,
          description: patch.description,
          discountPct: patch.discountPct,
          priceCents: patch.priceCents,
          startsAt: patch.startsAt ?? offer.startsAt,
          endsAt: patch.endsAt ?? offer.endsAt,
          walkIn,
          maxRedemptions: patch.maxRedemptions,
          pricePerYear: patch.pricePerYear,
          slotCapacity: patch.slotCapacity ?? offer.slotCapacity,
          slotMinutes: patch.slotMinutes ?? offer.slotMinutes ?? 60,
          resourceKey: patch.resourceKey ?? offer.resourceKey ?? "Main",
        });
    if (err) {
      setFormError(err);
      return null;
    }
    return patch;
  };

  const applyPicked = (d: Date) => {
    if (!picker) return;
    if (picker.field === "startsAt") setStartsAtDate(d);
    else setEndsAtDate(d);
  };

  const onSave = async (andPublish: boolean) => {
    if (savingLock.current) return;
    setFormError("");
    const patch = buildPatch();
    if (!patch) return;
    if (andPublish) {
      const endsAt = patch.endsAt ?? offer.endsAt;
      if (new Date(endsAt).getTime() <= Date.now()) {
        setFormError(
          "This draft's booking window has passed. Pick new dates before publishing.",
        );
        return;
      }
    }
    savingLock.current = true;
    setSaving(true);
    try {
      await updateOffer(offer.id, patch);
      if (andPublish) await publishOffer(offer.id);
      navigation.goBack();
    } catch (e) {
      Alert.alert(
        andPublish ? "Could not publish" : "Could not save",
        e instanceof Error ? e.message : "Please try again.",
      );
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  };

  return (
    <Screen keyboard>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <BackButton onPress={() => navigation.goBack()} />
        <PageHeading compact title="Edit offer." />
        {isLive && (
          <Text style={styles.liveNote}>
            Live offers can change their title, description and price — the
            booking window stays fixed once customers can book.
          </Text>
        )}

        <FormSection title="About the offer">
          <Input label="Title" value={title} onChangeText={setTitle} />
          <Input
            label="Description"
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
                if (!uri || !profile) return;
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
                value={price}
                onChangeText={(t: string) =>
                  setPrice(t.replace(/[^0-9.]/g, ""))
                }
                keyboardType="decimal-pad"
              />
            </View>
          </View>

          <SpotlightToggle value={isSpotlight} onChange={setIsSpotlight} />
          {!walkIn && (
            <AutoConfirmToggle value={autoConfirm} onChange={setAutoConfirm} />
          )}
        </FormSection>
        {!isLive && (
          <>
            <OfferModePicker walkIn={walkIn} onChange={setWalkIn} gym={gym} />
            {walkIn && (
              <WalkInOfferFields
                quantity={totalAvailable}
                onQuantity={setTotalAvailable}
                annual={pricePerYear}
                onAnnual={setPricePerYear}
              />
            )}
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
                    onPress={() =>
                      setPicker({ field: "startsAt", mode: "time" })
                    }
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
            {!walkIn && (
              <FormSection title="Booking slots">
                <Input
                  label="Court or service name"
                  value={resource}
                  onChangeText={setResource}
                  maxLength={80}
                />
                <SlotFields
                  capacity={capacity}
                  onCapacity={setCapacity}
                  minutes={duration}
                  onMinutes={setDuration}
                />
              </FormSection>
            )}
          </>
        )}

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

        {formError ? <Text style={styles.formError}>{formError}</Text> : null}
        <Button
          title="Save changes"
          onPress={() => void onSave(false)}
          loading={saving}
          style={styles.btn}
        />
        {!isLive && (
          <Button
            title="Publish now"
            variant="secondary"
            onPress={() => void onSave(true)}
            loading={saving}
            style={styles.btn}
          />
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl },
  status: { ...typography.label, color: colors.textDim, marginTop: spacing.xl },
  header: {
    ...typography.display,
    fontSize: 32,
    color: colors.text,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  liveNote: {
    ...typography.bodySmall,
    color: colors.textDim,
    marginBottom: spacing.md,
  },
  multiline: { height: 110, textAlignVertical: "top", paddingTop: spacing.md },
  label: { ...typography.label, color: colors.text, marginBottom: spacing.sm },
  coverPicker: {
    ...surfaces.field,
    height: 160,
    borderWidth: 1,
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
    ...typography.body,
    color: colors.textDim,
    marginBottom: spacing.sm,
    marginTop: spacing.lg,
  },
  pickerBox: {
    ...surfaces.field,
    height: 52,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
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
});
