import React, { useEffect, useRef, useState } from "react";
import { AppState, Modal, StyleSheet, Text, View } from "react-native";
import { CameraView } from "expo-camera";
import * as FileSystem from "expo-file-system/legacy";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "./Button";
import { colors, typography } from "../theme";

export function SelfieCamera({
  onCapture,
  onClose,
}: {
  onCapture: (uri: string) => void;
  onClose: () => void;
}) {
  const camera = useRef<CameraView>(null);
  const session = useRef(0);
  const lock = useRef(false);
  const [ready, setReady] = useState(false);
  const [taking, setTaking] = useState(false);
  const [mountFailed, setMountFailed] = useState(false);
  const [error, setError] = useState("");

  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        session.current++;
        close.current();
      }
    });
    return () => {
      session.current++;
      listener.remove();
    };
  }, []);

  const dismiss = () => {
    session.current++;
    onClose();
  };

  const take = async () => {
    if (!ready || !camera.current || lock.current) return;
    lock.current = true;
    const captureSession = session.current;
    setTaking(true);
    setError("");
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.65 });
      if (captureSession !== session.current) {
        if (photo?.uri)
          await FileSystem.deleteAsync(photo.uri, { idempotent: true }).catch(
            () => {},
          );
        return;
      }
      if (!photo?.uri) throw new Error("Please take your selfie again.");
      onCapture(photo.uri);
    } catch {
      if (captureSession === session.current)
        setError("Could not take your selfie. Please try again.");
    } finally {
      lock.current = false;
      if (captureSession === session.current) setTaking(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={dismiss}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.heading}>
          <Text style={styles.title}>Take your selfie</Text>
          <Text style={styles.copy}>
            Keep your face in view and look at the camera.
          </Text>
        </View>
        <View style={styles.preview}>
          {!mountFailed && (
            <CameraView
              ref={camera}
              style={StyleSheet.absoluteFill}
              facing="front"
              mode="picture"
              mirror
              onCameraReady={() => setReady(true)}
              onMountError={() => {
                setMountFailed(true);
                setReady(false);
                setError(
                  "The front camera is unavailable. Close this screen and try again.",
                );
              }}
            />
          )}
        </View>
        <View style={styles.controls}>
          {!!error && (
            <Text accessibilityRole="alert" style={styles.copy}>
              {error}
            </Text>
          )}
          <Button
            title="Take selfie"
            disabled={!ready}
            loading={taking}
            onPress={() => void take()}
          />
          <Button title="Cancel" variant="secondary" onPress={dismiss} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  heading: { padding: 20, gap: 8 },
  title: { ...typography.heading, color: colors.ink },
  copy: { ...typography.body, color: colors.textDim },
  preview: { flex: 1, overflow: "hidden", backgroundColor: colors.ink },
  controls: { padding: 20, gap: 12 },
});
