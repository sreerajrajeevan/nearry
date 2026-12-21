import React, { useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "./Button";
import { Input } from "./Input";
import { colors, typography } from "../theme";
import {
  confirmProfilePhoneCode,
  phoneVerificationEnabled,
  sendProfilePhoneCode,
} from "../services/profileVerification";

type Props = {
  userId: string;
  selfieChecked: boolean;
  selfiePending: boolean;
  phoneChecked: boolean;
  expanded: boolean;
  onProceed: () => void;
  onSelfie: () => void;
  onPhoneConfirmed: () => void;
};

export function ProfileVerificationCard({
  userId,
  selfieChecked,
  selfiePending,
  phoneChecked,
  expanded,
  onProceed,
  onSelfie,
  onPhoneConfirmed,
}: Props) {
  const [skipped, setSkipped] = useState(false);
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const number = phone.trim().replace(/[\s()-]/g, "");
  const validNumber = /^\+[1-9]\d{7,14}$/.test(number);
  const handleCode = async () => {
    if (lock.current || (sentTo ? !/^\d{6}$/.test(code) : !validNumber)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (sentTo) {
        await confirmProfilePhoneCode(userId, sentTo, code);
        setPhone("");
        setCode("");
        setSentTo("");
        onPhoneConfirmed();
      } else {
        await sendProfilePhoneCode(number);
        setSentTo(number);
      }
    } catch {
      setError(
        sentTo
          ? "Couldn’t confirm that code. Check it or request a new one."
          : "Couldn’t send an SMS. Check the number or try again shortly.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (!expanded && (skipped || (selfieChecked && phoneChecked))) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        Verify profile
      </Text>
      {!expanded ? (
        <>
          <Text style={styles.copy}>
            A selfie and a phone check help people feel more confident joining
            your plans. You can do this later.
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
            {Number(selfieChecked) + Number(phoneChecked)} of 2 steps complete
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
            2. Phone number {phoneChecked ? "· Complete" : ""}
          </Text>
          {!phoneChecked &&
            (phoneVerificationEnabled ? (
              <>
                <Text style={styles.copy}>
                  {sentTo
                    ? `Enter the SMS code sent to ${sentTo}.`
                    : "Use your country code. Your number stays private."}
                </Text>
                {sentTo ? (
                  <Input
                    label="SMS code"
                    value={code}
                    onChangeText={(value) => setCode(value.replace(/\D/g, ""))}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    maxLength={6}
                    editable={!busy}
                  />
                ) : (
                  <Input
                    label="Phone number"
                    placeholder="+91…"
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    autoComplete="tel"
                    editable={!busy}
                  />
                )}
                {!!error && (
                  <Text accessibilityRole="alert" style={styles.copy}>
                    {error}
                  </Text>
                )}
                <Button
                  title={sentTo ? "Verify code" : "Send SMS code"}
                  onPress={() => void handleCode()}
                  loading={busy}
                  disabled={sentTo ? code.length !== 6 : !validNumber}
                />
                {!!sentTo && (
                  <Button
                    title="Change number or request a new code"
                    variant="ghost"
                    disabled={busy}
                    onPress={() => {
                      setSentTo("");
                      setCode("");
                      setError("");
                    }}
                  />
                )}
              </>
            ) : (
              <Text style={styles.copy}>
                SMS verification is currently unavailable.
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
