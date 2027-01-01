import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { pickLibraryImage } from "./imageLibrary";
import { assertLive } from "./demoGuard";
import { getSupabase, isDemoMode } from "./supabase";
import { toChatMessage, type ChatMessage, type DbMessage } from "./mappers";
import {
  chatMediaPath,
  fitWithin,
  mediaLabel,
  MAX_VOICE_MS,
  MIN_VOICE_MS,
} from "../utils/chatMedia";
import type { OutgoingMedia } from "../utils/chatOutbox";
import { base64Bytes } from "../utils/base64Bytes";

const BUCKET = "chat_media";
const MAX_BYTES = 5 * 1024 * 1024;

async function readBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS === "web") {
    const response = await fetch(uri);
    if (!response.ok) throw new Error("Could not read the file.");
    return new Uint8Array(await response.arrayBuffer());
  }
  return base64Bytes(
    await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    }),
  );
}

/** Same path for every retry of one send, so a retry simply replaces the file. */
async function upload(path: string, media: OutgoingMedia) {
  const db = getSupabase();
  if (!db) throw new Error("Sign in to send files.");
  const bytes = await readBytes(media.uri);
  if (!bytes.length) throw new Error("The file is empty.");
  if (bytes.length > MAX_BYTES) throw new Error("That file is over 5 MB.");
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, {
    contentType: media.kind === "voice" ? "audio/mp4" : "image/jpeg",
    upsert: true,
  });
  if (error) throw new Error("Upload failed. Check your connection and retry.");
}

function checkMedia(media: OutgoingMedia) {
  if (
    media.kind === "voice" &&
    (!media.durationMs ||
      media.durationMs < MIN_VOICE_MS ||
      media.durationMs > MAX_VOICE_MS + 1500)
  )
    throw new Error("Voice messages can be up to 2 minutes.");
}

/** Voice note in any 1:1 chat, or a photo in a spare-tickets chat. */
export async function sendDirectMedia(
  conversationId: string,
  myId: string,
  media: OutgoingMedia,
  clientKey: string,
): Promise<ChatMessage> {
  assertLive("send messages");
  checkMedia(media);
  if (isDemoMode())
    return {
      id: `mock-media-${Date.now()}`,
      clientKey,
      conversationId,
      senderId: myId,
      senderName: "You",
      body: mediaLabel(media.kind),
      createdAt: new Date().toISOString(),
      mine: true,
      media: {
        kind: media.kind,
        path: media.uri,
        durationMs: media.durationMs,
        local: true,
      },
    };
  const path = chatMediaPath("dm", conversationId, myId, clientKey, media.kind);
  await upload(path, media);
  const { data, error } = await getSupabase()!.rpc("send_direct_media", {
    p_conversation: conversationId,
    p_kind: media.kind,
    p_path: path,
    p_duration_ms:
      media.kind === "voice"
        ? Math.min(MAX_VOICE_MS, Math.round(media.durationMs!))
        : null,
    p_client_key: clientKey,
  });
  if (error) throw new Error(error.message);
  return toChatMessage(data as DbMessage, myId);
}

/** Voice note in a plan group chat; returns the raw server row. */
export async function sendGroupVoice(
  groupId: string,
  myId: string,
  media: OutgoingMedia,
  clientKey: string,
): Promise<Record<string, unknown>> {
  assertLive("send messages");
  if (media.kind !== "voice") throw new Error("Only voice messages here.");
  checkMedia(media);
  if (isDemoMode())
    return {
      id: clientKey,
      client_key: clientKey,
      seq: Date.now(),
      sender_id: myId,
      sender_name: "You",
      body: mediaLabel("voice"),
      created_at: new Date().toISOString(),
      media_kind: "voice",
      media_path: media.uri,
      media_duration_ms: media.durationMs,
    };
  const path = chatMediaPath("group", groupId, myId, clientKey, "voice");
  await upload(path, media);
  const { data, error } = await getSupabase()!.rpc("send_plan_group_media", {
    p_group_id: groupId,
    p_kind: "voice",
    p_path: path,
    p_duration_ms: Math.min(MAX_VOICE_MS, Math.round(media.durationMs!)),
    p_client_key: clientKey,
  });
  if (error) throw new Error(error.message);
  return data as Record<string, unknown>;
}

const urls = new Map<string, { url: string; until: number }>();

/** A short-lived private link; local files are used as they are. */
export async function chatMediaUrl(
  path: string,
  local?: boolean,
): Promise<string> {
  if (local || /^(file|blob|data|content|ph|https?):/.test(path)) return path;
  const hit = urls.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const db = getSupabase();
  if (!db) throw new Error("Sign in to open this.");
  const { data, error } = await db.storage
    .from(BUCKET)
    .createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error("Couldn't open this file.");
  urls.set(path, { url: data.signedUrl, until: Date.now() + 50 * 60_000 });
  return data.signedUrl;
}

/** Pick or take a photo (e.g. a ticket QR), shrunk to at most 1600 px. */
export async function pickChatPhoto(
  source: "camera" | "library",
): Promise<OutgoingMedia | null> {
  const permission =
    source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : { granted: true };
  if (!permission.granted)
    throw new Error("Allow camera access in Settings to take a photo.");
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.9,
    allowsEditing: false,
  };
  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(options)
      : await pickLibraryImage(options);
  if (picked.canceled || !picked.assets?.[0]) return null;
  const asset = picked.assets[0];
  const size = fitWithin(asset.width, asset.height);
  const out = await ImageManipulator.manipulateAsync(
    asset.uri,
    size ? [{ resize: size }] : [],
    { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
  );
  return { kind: "image", uri: out.uri };
}
