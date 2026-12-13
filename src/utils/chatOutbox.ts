import type { ChatMedia, ChatMediaKind } from "./chatMedia";
import { mediaLabel } from "./chatMedia";

/** A voice note or photo still on this phone. */
export type OutgoingMedia = {
  kind: ChatMediaKind;
  uri: string;
  durationMs?: number;
};

export type OutgoingMessage = {
  id: string;
  body: string;
  createdAt: string;
  delivery: "sending" | "failed";
  /** Shown from the local file until the server copy arrives. */
  media?: ChatMedia;
  outgoingMedia?: OutgoingMedia;
};

/** Realtime can confirm a send before its HTTP response arrives. */
export function unconfirmedMessages(
  pending: OutgoingMessage[],
  confirmed: { id: string; mine: boolean; clientKey?: string }[],
) {
  const keys = new Set(
    confirmed.filter((m) => m.mine).flatMap((m) => [m.id, m.clientKey]),
  );
  return pending.filter((m) => !keys.has(m.id));
}

/** One id per tap; retries reuse it so an uncertain response cannot duplicate a send. */
export class ChatOutbox {
  private items: OutgoingMessage[] = [];
  private active = new Set<string>();
  constructor(private changed: (items: OutgoingMessage[]) => void) {}
  snapshot() {
    return this.items;
  }
  private publish() {
    this.changed([...this.items]);
  }
  add(id: string, body: string, media?: OutgoingMedia) {
    const trimmed = media ? mediaLabel(media.kind) : body.trim();
    if (
      !trimmed ||
      trimmed.length > 2000 ||
      this.items.some((m) => m.id === id)
    )
      return false;
    this.items = [
      ...this.items,
      {
        id,
        body: trimmed,
        createdAt: new Date().toISOString(),
        delivery: "sending",
        ...(media
          ? {
              outgoingMedia: media,
              media: {
                kind: media.kind,
                path: media.uri,
                durationMs: media.durationMs,
                local: true,
              },
            }
          : {}),
      },
    ];
    this.publish();
    return true;
  }
  async send(
    id: string,
    deliver: (
      body: string,
      key: string,
      media?: OutgoingMedia,
    ) => Promise<void>,
  ) {
    const item = this.items.find((m) => m.id === id);
    if (!item || this.active.has(id)) return;
    this.active.add(id);
    this.items = this.items.map((m) =>
      m.id === id ? { ...m, delivery: "sending" } : m,
    );
    this.publish();
    try {
      await deliver(item.body, id, item.outgoingMedia);
      this.items = this.items.filter((m) => m.id !== id);
    } catch {
      this.items = this.items.map((m) =>
        m.id === id ? { ...m, delivery: "failed" } : m,
      );
    } finally {
      this.active.delete(id);
      this.publish();
    }
  }
}
