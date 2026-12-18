import React, { useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button } from "./Button";
import { requireSupabase } from "../services/supabase";
import { colors, typography } from "../theme";

export function AccountWarning({
  id,
  message,
}: {
  id: string;
  message: string;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);
  async function acknowledge() {
    if (busy) return;
    setBusy(true);
    try {
      const { data, error } = await requireSupabase().rpc(
        "acknowledge_warning",
        { p_id: id },
      );
      if (error || data !== true) throw new Error();
      setDone(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  if (done) return null;
  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={() => setDone(true)}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <ScrollView>
            <Text style={styles.label}>NEARRY • ACCOUNT WARNING</Text>
            <Text accessibilityRole="header" style={styles.title}>
              Please review your account
            </Text>
            <Text style={styles.message}>{message}</Text>
            {failed && (
              <Text accessibilityRole="alert" style={styles.message}>
                Couldn’t save your response. Check your connection and try
                again.
              </Text>
            )}
          </ScrollView>
          <Button title="I understand" loading={busy} onPress={acknowledge} />
          {failed && (
            <Button
              title="Remind me later"
              variant="ghost"
              onPress={() => setDone(true)}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "#10182899",
    justifyContent: "center",
    alignItems: "center",
    padding: 22,
  },
  card: {
    width: "100%",
    maxWidth: 430,
    maxHeight: "88%",
    backgroundColor: colors.card,
    borderRadius: 24,
    padding: 22,
    gap: 16,
  },
  label: {
    color: colors.night,
    backgroundColor: colors.amberBright,
    alignSelf: "flex-start",
    padding: 8,
    borderRadius: 8,
    fontWeight: "700",
    fontSize: 12,
  },
  title: { ...typography.title, color: colors.ink, marginVertical: 14 },
  message: { ...typography.body, color: colors.ink, marginBottom: 10 },
});
