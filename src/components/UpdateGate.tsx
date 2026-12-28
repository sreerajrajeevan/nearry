import React, { useEffect, useRef, useState } from "react";
import { AppState, Modal, StyleSheet, Text, View } from "react-native";
import { Button } from "./Button";
import { BrandLogo } from "./BrandLogo";
import {
  checkRequiredUpdate,
  nudgeStoreUpdate,
  openRequiredUpdate,
} from "../services/appUpdate";
import { colors, spacing, typography, weight } from "../theme";

const RECHECK_MS = 60 * 60_000;

/**
 * Two kinds of update notice:
 * - everyday: Google Play's own prompt when a newer version is out (at most
 *   every 3 days, and only when Nearry is opened);
 * - emergency: if this build is below the minimum set in Supabase, a screen
 *   that can't be dismissed until the person updates.
 */
export function UpdateGate() {
  const [required, setRequired] = useState<{ message: string } | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const lastCheck = useRef(0);

  useEffect(() => {
    let live = true;
    const check = async (force = false) => {
      if (!force && Date.now() - lastCheck.current < RECHECK_MS) return;
      lastCheck.current = Date.now();
      const result = await checkRequiredUpdate();
      if (!live) return;
      if (result.required) {
        setRequired({ message: result.message });
        return;
      }
      setRequired(null);
      void nudgeStoreUpdate();
    };
    void check(true);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);

  if (!required) return null;
  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.page}>
        <BrandLogo width={168} />
        <Text accessibilityRole="header" style={styles.title}>
          Time to update Nearry
        </Text>
        <Text style={styles.body}>
          {required.message ||
            "This version is out of date. Update to keep using Nearry. It only takes a moment."}
        </Text>
        {!!openError && (
          <Text accessibilityRole="alert" style={styles.body}>
            {openError}
          </Text>
        )}
        <Button
          title="Update now"
          loading={opening}
          onPress={() => {
            setOpening(true);
            setOpenError("");
            void openRequiredUpdate()
              .catch(() =>
                setOpenError(
                  "Could not open the store. Check your connection and try again.",
                ),
              )
              .finally(() => setOpening(false));
          }}
          style={styles.button}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
    gap: spacing.md,
  },
  title: {
    fontSize: 28,
    color: colors.text,
    textAlign: "center",
    marginTop: spacing.lg,
    ...weight("800"),
  },
  body: {
    ...typography.body,
    color: colors.textDim,
    textAlign: "center",
    maxWidth: 360,
  },
  button: { alignSelf: "stretch", marginTop: spacing.lg },
});
