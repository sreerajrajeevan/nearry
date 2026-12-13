/** Voice notes in every chat; photos (e.g. a ticket QR) in spare-tickets chats. */
export type ChatMediaKind = "image" | "voice";

export type ChatMedia = {
  kind: ChatMediaKind;
  /** Storage path once sent; a local file uri while it is still sending. */
  path: string;
  durationMs?: number;
  local?: boolean;
};

export const MAX_VOICE_MS = 120_000;
export const MIN_VOICE_MS = 500;
export const VOICE_LABEL = "🎤 Voice message";
export const PHOTO_LABEL = "📷 Photo";

export const mediaLabel = (kind: ChatMediaKind) =>
  kind === "image" ? PHOTO_LABEL : VOICE_LABEL;

/** dm/<chat>/<me>/<key>.m4a or group/<group>/<me>/<key>.jpg */
export function chatMediaPath(
  scope: "dm" | "group",
  containerId: string,
  userId: string,
  key: string,
  kind: ChatMediaKind,
): string {
  const safe = /^[0-9a-f-]{36}$/;
  if (!safe.test(containerId) || !safe.test(userId))
    throw new Error("Invalid chat.");
  if (!/^[A-Za-z0-9-]{8,100}$/.test(key)) throw new Error("Invalid send.");
  return `${scope}/${containerId}/${userId}/${key}.${kind === "voice" ? "m4a" : "jpg"}`;
}

export function mediaFromRow(row: {
  media_kind?: string | null;
  media_path?: string | null;
  media_duration_ms?: number | null;
}): ChatMedia | undefined {
  if (row.media_kind !== "image" && row.media_kind !== "voice") return;
  if (!row.media_path) return;
  return {
    kind: row.media_kind,
    path: row.media_path,
    durationMs: row.media_duration_ms ?? undefined,
  };
}

/** 7_400 -> "0:07"; 83_000 -> "1:23". */
export function formatVoiceDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Fit a photo inside max x max, keeping its shape. */
export function fitWithin(
  width: number,
  height: number,
  max = 1600,
): { width: number; height: number } | null {
  if (!width || !height || (width <= max && height <= max)) return null;
  const scale = max / Math.max(width, height);
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}
