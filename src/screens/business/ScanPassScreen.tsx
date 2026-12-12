import React, { useRef, useState } from "react";
import { Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { BackButton } from "../../components/BackButton";
import { Button } from "../../components/Button";
import { Icon, IconName } from "../../components/Icon";
import { PageHeading } from "../../components/PageHeading";
import { Screen } from "../../components/Screen";
import { checkInBooking } from "../../services/bookings";
import { haptic } from "../../services/haptics";
import { colors, weight } from "../../theme";
import {
  CheckInResult,
  checkInHeadline,
  parsePassCode,
} from "../../utils/bookingPass";
import { formatTime, formatWhen } from "../../utils/format";

const TONE: Record<
  "good" | "warn" | "bad",
  { bg: string; fg: string; icon: IconName }
> = {
  good: { bg: colors.successSoft, fg: colors.success, icon: "check-circle" },
  warn: { bg: colors.amberSoft, fg: colors.amberDeep, icon: "alert-circle" },
  bad: { bg: colors.dangerSoft, fg: colors.red, icon: "x-circle" },
};

/**
 * Business check-in: scan a customer's pass (any of this business's offers)
 * or type its code. Shows who it's for and marks the booking used.
 */
export function ScanPassScreen() {
  const navigation = useNavigation();
  const [permission, requestPermission] = useCameraPermissions();
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Cameras report the same code many times a second; handle one at a time.
  const handling = useRef(false);
  const camera = Platform.OS !== "web";

  const check = async (text: string, force = false) => {
    const code = parsePassCode(text);
    if (!code) {
      setError("That isn't a Nearry pass. Check the code and try again.");
      return;
    }
    if (handling.current) return;
    handling.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await checkInBooking(code, force);
      setResult(r);
      haptic(r.result === "checked_in" ? "success" : "warning");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn't check in. Try again.",
      );
    } finally {
      setBusy(false);
      handling.current = false;
    }
  };

  const reset = () => {
    setResult(null);
    setTyped("");
    setError("");
  };

  const headline = result ? checkInHeadline(result) : null;
  const tone = headline ? TONE[headline.tone] : null;

  return (
    <Screen scroll keyboard style={styles.page}>
      <BackButton onPress={() => navigation.goBack()} />
      <PageHeading greeting="Check in a customer" title="Scan pass" />

      {result && headline && tone ? (
        <View style={styles.result}>
          <View style={[styles.banner, { backgroundColor: tone.bg }]}>
            <Icon name={tone.icon} size={20} color={tone.fg} />
            <Text style={[styles.bannerText, { color: tone.fg }]}>
              {headline.title}
            </Text>
          </View>
          {result.customerName ? (
            <View style={styles.details}>
              <Text style={styles.name}>
                {result.customerName} · {result.partySize}{" "}
                {result.partySize === 1 ? "person" : "people"}
              </Text>
              <Text style={styles.line}>{result.offerTitle}</Text>
              {!!result.startsAt && (
                <Text style={styles.line}>
                  {formatWhen(result.startsAt)}
                  {result.endsAt ? ` – ${formatTime(result.endsAt)}` : ""}
                </Text>
              )}
              <Text style={styles.code}>Pass {result.code}</Text>
              {result.result === "already" && !!result.checkedInAt && (
                <Text style={styles.line}>
                  Checked in at {formatTime(result.checkedInAt)}
                </Text>
              )}
            </View>
          ) : (
            <Text style={styles.line}>
              {result.result === "other_business"
                ? "It belongs to a booking at another business."
                : "Check the code with the customer and try again."}
            </Text>
          )}
          {result.result === "wrong_time" && (
            <Button
              title="Check in anyway"
              variant="secondary"
              loading={busy}
              onPress={() => void check(result.code ?? typed, true)}
            />
          )}
          <Button title="Scan next" onPress={reset} />
        </View>
      ) : (
        <>
          {camera &&
            (permission?.granted ? (
              <View style={styles.cameraBox}>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onBarcodeScanned={
                    busy ? undefined : ({ data }) => void check(data)
                  }
                />
                <View style={styles.frame} pointerEvents="none" />
              </View>
            ) : (
              <View style={styles.askBox}>
                <Icon name="camera" size={28} color={colors.amberDeep} />
                <Text style={styles.askText}>
                  Allow the camera to scan customers' passes.
                </Text>
                {permission?.canAskAgain === false ? (
                  <Text style={styles.line}>
                    Camera access is off for Nearry. Turn it on in your phone's
                    settings, or type the code below.
                  </Text>
                ) : (
                  <Button
                    title="Allow camera"
                    variant="secondary"
                    onPress={() => void requestPermission()}
                  />
                )}
              </View>
            ))}
          <Text style={styles.or}>
            {camera ? "Or type the code" : "Type the code"}
          </Text>
          <TextInput
            value={typed}
            onChangeText={(v) => {
              setTyped(v);
              setError("");
            }}
            placeholder="NR-7K4Q2M"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={16}
            accessibilityLabel="Pass code"
            style={styles.input}
            placeholderTextColor={colors.borderStrong}
            onSubmitEditing={() => void check(typed)}
          />
          <Button
            title="Check in"
            loading={busy}
            disabled={!typed.trim()}
            onPress={() => void check(typed)}
          />
        </>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 14, paddingBottom: 32 },
  cameraBox: {
    height: 300,
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: colors.night,
    alignItems: "center",
    justifyContent: "center",
  },
  frame: {
    width: 190,
    height: 190,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: colors.amber,
  },
  askBox: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  askText: {
    fontSize: 15,
    color: colors.ink,
    textAlign: "center",
    ...weight("700"),
  },
  or: { fontSize: 14, color: colors.textDim, ...weight("600") },
  input: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    fontSize: 20,
    letterSpacing: 2,
    color: colors.ink,
    ...weight("700"),
  },
  result: { gap: 12 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    padding: 14,
  },
  bannerText: { fontSize: 17, ...weight("800") },
  details: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 18,
    gap: 4,
  },
  name: { fontSize: 20, color: colors.ink, ...weight("800") },
  line: { fontSize: 15, lineHeight: 21, color: colors.textDim },
  code: { fontSize: 14, color: colors.amberDeep, ...weight("700") },
  error: { fontSize: 14, color: colors.red },
});
