import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "./Button";
import { colors, typography } from "../theme";

type Props = {
  selfieChecked: boolean;
  selfiePending: boolean;
  onSelfie: () => void;
};

export function ProfileVerificationCard({
  selfieChecked,
  selfiePending,
  onSelfie,
}: Props) {
  const [skipped, setSkipped] = useState(false);

  if (skipped || selfieChecked) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {selfiePending ? "Selfie in review" : "Verify profile"}
      </Text>
      {!selfiePending && (
        <Text style={styles.copy}>
          A selfie check helps people feel more confident joining your plans.
          You can do this later.
        </Text>
      )}
      <Button
        title={selfiePending ? "View selfie review" : "Proceed"}
        onPress={onSelfie}
      />
      {!selfiePending && (
        <Button title="Skip" variant="ghost" onPress={() => setSkipped(true)} />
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
  copy: { ...typography.bodySmall, color: colors.textDim },
});
