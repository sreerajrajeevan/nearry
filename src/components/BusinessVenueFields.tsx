import React, { useRef, useState } from "react";
import { Text, View } from "react-native";
import * as Location from "expo-location";
import { Alert } from "../services/appAlert";
import { requestLocationPermission } from "../services/location";
import { withDeadline } from "../utils/deadline";
import { usePlaceSuggestions } from "../hooks/usePlaceSuggestions";
import type { BusinessVenueSubmission } from "../utils/businessVenue";
import { colors, spacing, typography } from "../theme";
import { Input } from "./Input";
import { Button } from "./Button";
import { PlaceSuggestions } from "./PlaceSuggestions";

export function BusinessVenueFields({
  value,
  onChange,
  disabled,
  onLocatingChange,
}: {
  value: BusinessVenueSubmission;
  onChange: (venue: BusinessVenueSubmission) => void;
  disabled?: boolean;
  onLocatingChange: (busy: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const request = useRef(false);
  const selected =
    Number.isFinite(value.latitude) && Number.isFinite(value.longitude);
  const suggestions = usePlaceSuggestions(
    query,
    undefined,
    !selected && !disabled && !locating,
  );

  async function useCurrentLocation() {
    if (request.current) return;
    request.current = true;
    setLocating(true);
    onLocatingChange(true);
    setError("");
    try {
      if (!(await requestLocationPermission()))
        throw new Error(
          "Location access is off. Search for your business instead.",
        );
      const { coords } = await withDeadline(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        15_000,
      );
      const point = { latitude: coords.latitude, longitude: coords.longitude };
      const addresses = await withDeadline(
        Location.reverseGeocodeAsync(point),
        2500,
      ).catch(() => []);
      const address = addresses[0];
      const label = [
        address?.street,
        address?.district,
        address?.city,
        address?.region,
        address?.postalCode,
      ]
        .filter(Boolean)
        .join(", ");
      onChange({
        ...value,
        ...point,
        area: (
          address?.district ||
          address?.city ||
          value.area ||
          "Pinned location"
        ).slice(0, 120),
        address: (label.length >= 8
          ? label
          : "Location pinned at the business"
        ).slice(0, 500),
        source: "device",
      });
      setQuery("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not get your location. Search for your business instead.",
      );
    } finally {
      request.current = false;
      setLocating(false);
      onLocatingChange(false);
    }
  }

  return (
    <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
      {selected ? (
        <>
          <Text style={{ ...typography.body, color: colors.ink }}>
            {value.source === "device"
              ? "Current location selected"
              : "Business location selected"}
          </Text>
          <Text style={{ ...typography.caption, color: colors.textDim }}>
            {value.address}
          </Text>
          <Button
            title="Change location"
            variant="ghost"
            disabled={disabled}
            onPress={() => {
              onChange({
                ...value,
                address: "",
                latitude: NaN,
                longitude: NaN,
                source: "manual",
              });
              setError("");
            }}
          />
        </>
      ) : (
        <>
          <Input
            label="Business location"
            placeholder="Search by business name or landmark"
            value={query}
            onChangeText={setQuery}
            editable={!disabled && !locating}
          />
          {!disabled && !locating && query.trim().length >= 3 && (
            <PlaceSuggestions
              places={suggestions.places}
              loading={suggestions.loading}
              error={suggestions.error}
              onRetry={suggestions.retry}
              sessionToken={suggestions.sessionToken}
              onSessionEnd={suggestions.onSessionEnd}
              selectionLabel="Use location"
              onSelect={(place) => {
                const label = place.address.trim() || place.name.trim();
                onChange({
                  ...value,
                  latitude: place.latitude,
                  longitude: place.longitude,
                  area: (value.area || place.name).slice(0, 120),
                  address: (label.length >= 8
                    ? label
                    : `${label} · Selected location`
                  ).slice(0, 500),
                  source: "manual",
                });
                setQuery("");
                setError("");
              }}
            />
          )}
          <Button
            title="Use current location"
            variant="secondary"
            loading={locating}
            disabled={disabled}
            onPress={() =>
              Alert.alert(
                "Use your current location?",
                "People will see this as your business location after approval. Continue only if you’re at your business.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Use location",
                    onPress: () => void useCurrentLocation(),
                  },
                ],
              )
            }
          />
        </>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: colors.red }}>
          {error}
        </Text>
      )}
    </View>
  );
}
