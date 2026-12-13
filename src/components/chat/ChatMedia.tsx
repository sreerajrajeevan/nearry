import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Image } from "expo-image";
import {
  AudioQuality,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from "expo-audio";
import { Icon } from "../Icon";
import { colors } from "../../theme/colors";
import { weight } from "../../theme/typography";
import { chatMediaUrl } from "../../services/chatMedia";
import {
  formatVoiceDuration,
  MAX_VOICE_MS,
  MIN_VOICE_MS,
  type ChatMedia,
} from "../../utils/chatMedia";

/** Resolves a private file to a short-lived link (or the local file). */
function useMediaUrl(media: ChatMedia) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    chatMediaUrl(media.path, media.local)
      .then((u) => live && setUrl(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [media.path, media.local]);
  return { url, failed };
}

/** A photo in the chat; tap to see it full screen (e.g. to scan a QR). */
export function ChatPhoto({
  media,
  onLongPress,
}: {
  media: ChatMedia;
  onLongPress?: () => void;
}) {
  const { url, failed } = useMediaUrl(media);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel="Photo. Tap to view full screen"
        onPress={() => url && setOpen(true)}
        onLongPress={onLongPress}
        delayLongPress={350}
        style={styles.photo}
      >
        {url ? (
          <Image
            source={{ uri: url }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
          />
        ) : failed ? (
          <Text style={styles.photoError}>Photo unavailable</Text>
        ) : (
          <ActivityIndicator color={colors.textDim} />
        )}
      </Pressable>
      <Modal
        visible={open}
        animationType="fade"
        onRequestClose={() => setOpen(false)}
        statusBarTranslucent
      >
        <View style={styles.viewer}>
          {url && (
            <Image
              source={{ uri: url }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              accessibilityLabel="Photo"
            />
          )}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            onPress={() => setOpen(false)}
            style={styles.close}
          >
            <Icon name="x" size={26} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </Modal>
    </>
  );
}

/** Play/pause, progress and length of a voice note. */
export function VoiceNote({
  media,
  mine,
}: {
  media: ChatMedia;
  mine: boolean;
}) {
  const { url, failed } = useMediaUrl(media);
  const player = useAudioPlayer(url ? { uri: url } : null, {
    updateInterval: 200,
  });
  const status = useAudioPlayerStatus(player);
  const total =
    status.duration > 0 ? status.duration * 1000 : (media.durationMs ?? 0);
  const at = status.currentTime * 1000;
  const progress = total ? Math.min(1, at / total) : 0;
  useEffect(() => {
    if (status.didJustFinish) {
      player.pause();
      void player.seekTo(0);
    }
  }, [status.didJustFinish, player]);
  const toggle = async () => {
    if (!url) return;
    if (status.playing) return player.pause();
    await setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
    });
    if (total && at >= total - 150) await player.seekTo(0);
    player.play();
  };
  return (
    <View style={styles.voice}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={
          failed
            ? "Voice message unavailable"
            : status.playing
              ? "Pause voice message"
              : `Play voice message, ${formatVoiceDuration(total)}`
        }
        disabled={!url}
        onPress={() => void toggle()}
        style={[styles.play, mine ? styles.playMine : styles.playTheirs]}
      >
        {!url && !failed ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <Icon
            name={failed ? "alert-circle" : status.playing ? "pause" : "play"}
            size={18}
            color={colors.text}
          />
        )}
      </TouchableOpacity>
      <View style={styles.wave}>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
        <Text style={styles.voiceTime}>
          {formatVoiceDuration(status.playing || at > 0 ? at : total)}
        </Text>
      </View>
    </View>
  );
}

const VOICE_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
    audioQuality: AudioQuality.MEDIUM,
  },
};

export async function askForMicrophone(): Promise<boolean> {
  const { granted } = await requestRecordingPermissionsAsync();
  return granted;
}

/**
 * Replaces the text box while recording: red dot, timer, bin and send.
 * Stops by itself at 2 minutes.
 */
export function VoiceRecorderBar({
  onCancel,
  onDone,
  onError,
}: {
  onCancel: () => void;
  onDone: (uri: string, durationMs: number) => void;
  onError: (message: string) => void;
}) {
  const recorder = useAudioRecorder(VOICE_OPTIONS);
  const state = useAudioRecorderState(recorder, 200);
  const finished = useRef(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
        });
        await recorder.prepareToRecordAsync();
        if (live) recorder.record();
      } catch {
        if (live) onError("Couldn't start recording. Please try again.");
      }
    })();
    return () => {
      live = false;
      if (!finished.current) void recorder.stop().catch(() => undefined);
      void setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => undefined);
    };
    // Start once when the bar opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const stop = async (send: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const duration = state.durationMillis;
    try {
      await recorder.stop();
    } catch {
      // Keep going: the file may still be there.
    }
    const uri = recorder.uri;
    if (!send) return onCancel();
    if (!uri || duration < MIN_VOICE_MS)
      return onError("Hold on a little longer to record a voice message.");
    onDone(uri, Math.min(duration, MAX_VOICE_MS));
  };
  useEffect(() => {
    if (state.isRecording && state.durationMillis >= MAX_VOICE_MS)
      void stop(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.durationMillis, state.isRecording]);
  return (
    <View style={styles.recorder} accessibilityLiveRegion="polite">
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Delete recording"
        onPress={() => void stop(false)}
        style={styles.bin}
      >
        <Icon name="trash-2" size={20} color={colors.red} />
      </TouchableOpacity>
      <View style={styles.recording}>
        <View style={styles.dot} />
        <Text style={styles.recordingText}>
          {formatVoiceDuration(state.durationMillis)}
        </Text>
        <Text style={styles.recordingHint}>
          Recording · max {formatVoiceDuration(MAX_VOICE_MS)}
        </Text>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Send voice message"
        onPress={() => void stop(true)}
        style={styles.sendVoice}
      >
        <Icon name="arrow-up" size={22} color={colors.onAmber} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: {
    width: 220,
    height: 220,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#E7E1D6",
    alignItems: "center",
    justifyContent: "center",
  },
  photoError: { fontSize: 13, color: colors.textDim },
  viewer: { flex: 1, backgroundColor: "#000000" },
  close: {
    position: "absolute",
    top: 48,
    right: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  voice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: 220,
    paddingVertical: 2,
  },
  play: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  playMine: { backgroundColor: "#F2D27A" },
  playTheirs: { backgroundColor: "#EFEAE0" },
  wave: { flex: 1, gap: 6 },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(17,24,39,0.15)",
    overflow: "hidden",
  },
  fill: { height: 4, backgroundColor: colors.text },
  voiceTime: { fontSize: 12, color: colors.textDim, ...weight("600") },
  recorder: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  bin: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  recording: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: "#FEE2E2",
    paddingHorizontal: 14,
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red },
  recordingText: { fontSize: 16, color: colors.text, ...weight("700") },
  recordingHint: { fontSize: 12, color: colors.textDim, flex: 1 },
  sendVoice: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.amber,
    alignItems: "center",
    justifyContent: "center",
  },
});
