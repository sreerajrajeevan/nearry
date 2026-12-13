import { useMemo, useState } from "react";
import * as Crypto from "expo-crypto";
import {
  ChatOutbox,
  type OutgoingMedia,
  type OutgoingMessage,
} from "../utils/chatOutbox";

/** Each room/account owns its pending sends; old responses cannot enter a new room. */
export function useChatOutbox(room: string) {
  const [snapshot, setSnapshot] = useState<{
    owner: ChatOutbox;
    items: OutgoingMessage[];
  } | null>(null);
  const outbox = useMemo(() => {
    const box = new ChatOutbox((items) => setSnapshot({ owner: box, items }));
    return box;
  }, [room]);
  return {
    pending: snapshot?.owner === outbox ? snapshot.items : outbox.snapshot(),
    enqueue(body: string, media?: OutgoingMedia) {
      const id = Crypto.randomUUID();
      return outbox.add(id, body, media) ? id : null;
    },
    deliver: (
      id: string,
      send: (body: string, key: string, media?: OutgoingMedia) => Promise<void>,
    ) => outbox.send(id, send),
  };
}
