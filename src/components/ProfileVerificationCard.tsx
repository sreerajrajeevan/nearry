import React, { useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, Text, View } from "react-native";
import { Button } from "./Button";
import { colors, typography } from "../theme";
import {
  isOwnWhatsAppVerified,
  startWhatsAppVerification,
  whatsappVerificationEnabled,
} from "../services/profileVerification";

type Props = {
  selfieChecked: boolean;
  selfiePending: boolean;
  whatsappChecked: boolean;
  expanded: boolean;
  onProceed: () => void;
  onSelfie: () => void;
  onWhatsAppConfirmed: () => void;
};

export function ProfileVerificationCard({
  selfieChecked,
  selfiePending,
  whatsappChecked,
  expanded,
  onProceed,
  onSelfie,
  onWhatsAppConfirmed,
}: Props) {
  const [skipped, setSkipped] = useState(false);
  const [opened, setOpened] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (!opened || whatsappChecked) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active")
        void isOwnWhatsAppVerified()
          .then((verified) => {
            if (verified) onWhatsAppConfirmed();
          })
          .catch(() => {});
    });
    return () => subscription.remove();
  }, [opened, whatsappChecked, onWhatsAppConfirmed]);

  const run = async (checkOnly: boolean) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (checkOnly) {
        if (await isOwnWhatsAppVerified()) onWhatsAppConfirmed();
        else
          setMessage(
            "We haven’t received the message yet. Tap Send in WhatsApp, then check again.",
          );
      } else {
        const link = await startWhatsAppVerification();
        if (link) {
          setOpened(true);
          await Linking.openURL(link);
        } else if (await isOwnWhatsAppVerified()) {
          onWhatsAppConfirmed();
        }
      }
    } catch {
      setMessage("Couldn’t complete this step. Please try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (!expanded && (skipped || (selfieChecked && whatsappChecked))) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        Verify profile
      </Text>
      {!expanded ? (
        <>
          <Text style={styles.copy}>
            A selfie and a WhatsApp check help people feel more confident
            joining your plans. You can do this later.
          </Text>
          <Button title="Proceed" onPress={onProceed} />
          <Button
            title="Skip"
            variant="ghost"
            onPress={() => setSkipped(true)}
          />
        </>
      ) : (
        <>
          <Text style={styles.copy}>
            {Number(selfieChecked) + Number(whatsappChecked)} of 2 steps
            complete
          </Text>
          <Text style={styles.label}>
            1. Selfie{" "}
            {selfieChecked ? "· Complete" : selfiePending ? "· In review" : ""}
          </Text>
          <Button
            title={
              selfieChecked || selfiePending
                ? "View selfie review"
                : "Verify selfie"
            }
            variant="ghost"
            onPress={onSelfie}
          />
          <Text style={styles.label}>
            2. WhatsApp {whatsappChecked ? "· Complete" : ""}
          </Text>
          {!whatsappChecked &&
            (whatsappVerificationEnabled ? (
              <>
                <Text style={styles.copy}>
                  Send the prefilled message to Nearry on WhatsApp. Your
                  WhatsApp account stays private.
                </Text>
                <Button
                  title={
                    opened ? "Open WhatsApp again" : "Verify with WhatsApp"
                  }
                  onPress={() => void run(false)}
                  disabled={busy}
                />
                {opened && (
                  <Button
                    title="Check verification"
                    onPress={() => void run(true)}
                    variant="ghost"
                    disabled={busy}
                  />
                )}
                {!!message && (
                  <Text accessibilityRole="alert" style={styles.copy}>
                    {message}
                  </Text>
                )}
              </>
            ) : (
              <Text style={styles.copy}>
                WhatsApp verification is currently unavailable.
              </Text>
            ))}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  title: { ...typography.heading, color: colors.ink },
  label: { ...typography.label, color: colors.ink },
  copy: { ...typography.bodySmall, color: colors.textDim },
});
