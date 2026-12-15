type Store = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
type Manifest = { version: 1; generation: string; count: number };
/** Tokens live only in the encrypted store. Chunking avoids native per-item size limits. */
export function createChunkedAuthStorage(
  secure: Store,
  legacy: Store,
  random: () => string,
) {
  const queues = new Map<string, Promise<unknown>>();
  const enqueue = <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const next = (queues.get(key) ?? Promise.resolve())
      .catch(() => {})
      .then(run);
    queues.set(key, next);
    void next
      .finally(() => {
        if (queues.get(key) === next) queues.delete(key);
      })
      .catch(() => {});
    return next;
  };
  const prefix = (key: string) =>
    `nearry.auth.${Array.from(key)
      .map((c) => c.codePointAt(0)!.toString(16))
      .join("-")}`;
  const readManifest = async (key: string): Promise<Manifest | null> => {
    const raw = await secure.getItem(prefix(key));
    if (!raw) return null;
    const m = JSON.parse(raw);
    if (
      m?.version !== 1 ||
      !/^[a-zA-Z0-9-]{8,80}$/.test(m.generation) ||
      !Number.isInteger(m.count) ||
      m.count < 1 ||
      m.count > 256
    )
      throw new Error("Saved sign-in is unavailable. Please sign in again.");
    return m;
  };
  const clean = async (key: string, m: Manifest | null) => {
    if (m)
      await Promise.all(
        Array.from({ length: m.count }, (_, i) =>
          secure
            .removeItem(`${prefix(key)}.${m.generation}.${i}`)
            .catch(() => {}),
        ),
      );
  };
  const write = async (key: string, value: string) => {
    const chunks: string[] = [];
    const chars = Array.from(value);
    for (let i = 0; i < chars.length; i += 450)
      chunks.push(chars.slice(i, i + 450).join(""));
    if (!chunks.length) chunks.push("");
    if (chunks.length > 256)
      throw new Error("Saved sign-in is too large for this device.");
    const old = await readManifest(key),
      m: Manifest = { version: 1, generation: random(), count: chunks.length };
    try {
      for (let i = 0; i < chunks.length; i++)
        await secure.setItem(`${prefix(key)}.${m.generation}.${i}`, chunks[i]);
      await secure.setItem(prefix(key), JSON.stringify(m));
    } catch (e) {
      await clean(key, m);
      throw e;
    }
    // A successful migration must not leave the previous plaintext token behind.
    await legacy.removeItem(key);
    await legacy.removeItem(`${prefix(key)}.removed`);
    await clean(key, old);
  };
  // The sign-in library reads the session before every backend request.
  // Reading it from the encrypted store each time cost about 10 Keystore
  // round trips per request, one request at a time. The encrypted store
  // stays the source of truth; memory only spares repeat reads.
  const cache = new Map<string, string | null>();
  const pending = new Map<string, Promise<string | null>>();
  const versions = new Map<string, number>();
  const bump = (key: string) => {
    const v = (versions.get(key) ?? 0) + 1;
    versions.set(key, v);
    pending.delete(key);
    return v;
  };
  const read = (key: string) =>
    enqueue(key, async (): Promise<string | null> => {
      if (await legacy.getItem(`${prefix(key)}.removed`)) return null;
      const m = await readManifest(key);
      if (m) {
        let value = "";
        for (let i = 0; i < m.count; i++) {
          const part = await secure.getItem(
            `${prefix(key)}.${m.generation}.${i}`,
          );
          if (part === null)
            throw new Error(
              "Saved sign-in is incomplete. Please sign in again.",
            );
          value += part;
        }
        await legacy.removeItem(key);
        return value;
      }
      const value = await legacy.getItem(key);
      if (value !== null) await write(key, value);
      return value;
    });
  return {
    getItem: (key: string): Promise<string | null> => {
      if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
      const inFlight = pending.get(key);
      if (inFlight) return inFlight;
      const version = versions.get(key) ?? 0;
      const next = read(key).then((value) => {
        // A save or sign-out since this read started wins.
        if ((versions.get(key) ?? 0) === version) {
          cache.set(key, value);
          pending.delete(key);
        }
        return value;
      });
      next.catch(() => {
        if (pending.get(key) === next) pending.delete(key);
      });
      pending.set(key, next);
      return next;
    },
    setItem: async (key: string, value: string) => {
      const version = bump(key);
      cache.delete(key);
      try {
        await enqueue(key, () => write(key, value));
        if (versions.get(key) === version) cache.set(key, value);
      } catch (e) {
        // Unknown what the store holds now: read it again next time.
        if (versions.get(key) === version) cache.delete(key);
        throw e;
      }
    },
    removeItem: async (key: string) => {
      const version = bump(key);
      // Signed out in memory at once, even if the encrypted delete is slow.
      cache.set(key, null);
      await enqueue(key, async () => {
        // The non-sensitive tombstone prevents restoration even if encrypted deletion fails.
        await legacy.setItem(`${prefix(key)}.removed`, "1");
        await legacy.removeItem(key).catch(() => {});
        const m = await readManifest(key).catch(() => null);
        await secure.removeItem(prefix(key)).catch(() => {});
        await clean(key, m);
      });
      if (versions.get(key) === version) cache.set(key, null);
    },
  };
}
