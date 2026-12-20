import React from "react";
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { MAX_PLACES, settledPlaces, typedPlaces } from "../utils/slotPlaces";
import { colors, typography, weight } from "../theme";
import { Icon } from "./Icon";
import { Input } from "./Input";
import { Button } from "./Button";
import { Alert } from "../services/appAlert";

export const SLOT_MINUTES = [30, 45, 60, 90, 120] as const;

/** A titled card that groups related offer fields. */
export function FormSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {!!hint && <Text style={styles.sectionHint}>{hint}</Text>}
      {children}
    </View>
  );
}

/** How many people one slot takes, and how long a slot lasts. */
export function SlotFields({
  capacity,
  onCapacity,
  minutes,
  onMinutes,
}: {
  capacity: string;
  onCapacity: (value: string) => void;
  minutes: string;
  onMinutes: (value: string) => void;
}) {
  const places = Math.max(1, Number(capacity) || 1);
  const step = (delta: number) =>
    onCapacity(String(Math.min(MAX_PLACES, Math.max(1, places + delta))));
  return (
    <View style={styles.slots}>
      <View style={styles.stepperRow}>
        <View style={styles.flex}>
          <Text style={styles.label}>People per slot</Text>
          <Text style={styles.hint}>How many can book the same time</Text>
        </View>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fewer people per slot"
            disabled={places <= 1}
            onPress={() => step(-1)}
            style={({ pressed }) => [
              styles.stepButton,
              places <= 1 && styles.disabled,
              pressed && pressedStyle,
            ]}
          >
            <Icon name="minus" size={18} color={colors.ink} />
          </Pressable>
          <TextInput
            accessibilityLabel="People per slot"
            value={capacity}
            onChangeText={(text) => onCapacity(typedPlaces(text))}
            onBlur={() => onCapacity(settledPlaces(capacity))}
            keyboardType="number-pad"
            inputMode="numeric"
            maxLength={3}
            selectTextOnFocus
            style={styles.stepInput}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More people per slot"
            disabled={places >= MAX_PLACES}
            onPress={() => step(1)}
            style={({ pressed }) => [
              styles.stepButton,
              places >= MAX_PLACES && styles.disabled,
              pressed && pressedStyle,
            ]}
          >
            <Icon name="plus" size={18} color={colors.ink} />
          </Pressable>
        </View>
      </View>
      <Text style={[styles.label, styles.gap]}>Each slot lasts</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Slot length"
        style={styles.chips}
      >
        {SLOT_MINUTES.map((value) => {
          const on = Number(minutes) === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              aria-checked={on}
              accessibilityLabel={`${value} minutes`}
              onPress={() => onMinutes(String(value))}
              style={({ pressed }) => [
                styles.chip,
                on && styles.chipOn,
                pressed && pressedStyle,
              ]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {value < 60 ? `${value} min` : `${value / 60} hr`}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Spotlight puts the offer in the Home carousel. */
export function SpotlightToggle({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.spotlight}>
      <View style={styles.spotIcon}>
        <Icon name="star" size={18} color={colors.night} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.label}>Spotlight on Home</Text>
        <Text style={styles.hint}>Show it in the offers carousel</Text>
      </View>
      <Switch
        accessibilityLabel="Spotlight on Home"
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.amber, false: colors.border }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

export const AUTO_CONFIRM_WARNING = {
  title: "Confirm bookings automatically?",
  message:
    "Every booking for this offer will be confirmed the moment it's made, up to your slot limit. You won't be able to approve or decline people one by one. You can still cancel a booking if you have to.",
};

/**
 * Per-offer switch: confirm bookings without waiting for the business.
 * Turning it on asks first, because nobody can be declined afterwards.
 */
export function AutoConfirmToggle({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const change = (next: boolean) => {
    if (!next) return onChange(false);
    Alert.alert(AUTO_CONFIRM_WARNING.title, AUTO_CONFIRM_WARNING.message, [
      { text: "Cancel", style: "cancel" },
      { text: "Turn on", onPress: () => onChange(true) },
    ]);
  };
  return (
    <View style={styles.spotlight}>
      <View style={styles.spotIcon}>
        <Icon name="zap" size={18} color={colors.night} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.label}>Confirm bookings automatically</Text>
        <Text style={styles.hint}>
          {value
            ? "On: every booking is accepted instantly"
            : "Off: you confirm each booking"}
        </Text>
      </View>
      <Switch
        accessibilityLabel="Confirm bookings automatically"
        value={value}
        onValueChange={change}
        trackColor={{ true: colors.amber, false: colors.border }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

/** Shown the moment a finger lands on a control. */
const pressedStyle = { opacity: 0.6 };
const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  section: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 12,
  },
  sectionTitle: {
    ...typography.heading,
    color: colors.ink,
    ...weight("800"),
    marginBottom: 4,
  },
  sectionHint: {
    ...typography.caption,
    color: colors.textDim,
    marginBottom: 8,
  },
  slots: { gap: 4 },
  label: { ...typography.body, color: colors.ink, ...weight("700") },
  hint: { ...typography.caption, color: colors.textDim, marginTop: 1 },
  gap: { marginTop: 14, marginBottom: 6 },
  stepperRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
  },
  disabled: { opacity: 0.35 },
  stepInput: {
    width: 72,
    height: 44,
    paddingVertical: 0,
    paddingHorizontal: 4,
    textAlign: "center",
    ...typography.title,
    color: colors.ink,
    ...weight("800"),
    borderBottomWidth: 1.5,
    borderBottomColor: colors.hairline,
  },
  chips: { flexDirection: "row", gap: 6 },
  chip: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  chipOn: { backgroundColor: colors.night, borderColor: colors.night },
  chipText: { ...typography.caption, color: colors.gray800, ...weight("700") },
  chipTextOn: { color: "#FFFFFF" },
  spotlight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.amberSoft,
  },
  spotIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.amberBright,
  },
});

export function OfferModePicker({
  walkIn,
  onChange,
  gym = false,
}: {
  walkIn: boolean;
  onChange: (walkIn: boolean) => void;
  gym?: boolean;
}) {
  if (gym)
    return (
      <FormSection title="Gym offer">
        <Text style={styles.hint}>
          Customers claim from one total for the whole offer.
        </Text>
      </FormSection>
    );
  return (
    <FormSection
      title="Offer type"
      hint={
        walkIn
          ? "For memberships, walk-in discounts and deals redeemed at your venue."
          : "For courts, appointments and services that reserve a specific time."
      }
    >
      <Button
        title="Shared quantity · no time slots"
        variant={walkIn ? "solid" : "secondary"}
        onPress={() => onChange(true)}
      />
      <Button
        title="Timed bookings · places per slot"
        variant={walkIn ? "secondary" : "solid"}
        onPress={() => onChange(false)}
      />
    </FormSection>
  );
}

export function WalkInOfferFields({
  quantity,
  onQuantity,
  annual,
  onAnnual,
}: {
  quantity: string;
  onQuantity: (quantity: string) => void;
  annual: boolean;
  onAnnual: (annual: boolean) => void;
}) {
  return (
    <FormSection
      title="Total availability"
      hint="This quantity is shared across the whole offer. Leave it blank for an unlimited deal."
    >
      <Input
        label="Total claims for the whole offer"
        value={quantity}
        onChangeText={(value) => onQuantity(value.replace(/[^0-9]/g, ""))}
        keyboardType="number-pad"
        maxLength={5}
        placeholder="e.g. 10"
      />
      <Button
        title={
          annual ? "Annual membership price selected" : "Price is for one year"
        }
        variant={annual ? "solid" : "secondary"}
        onPress={() => onAnnual(!annual)}
      />
    </FormSection>
  );
}
