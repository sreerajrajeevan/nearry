import { reportBackendFailure } from "../services/diagnostics";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  readScreenCache,
  screenCacheGeneration,
  writeScreenCache,
} from "../utils/screenCache";
import { useFocusEffect } from "@react-navigation/native";

/** Focus-scoped data: stale accounts/screens and older responses cannot win. */
export function useLiveQuery<T>(
  key: string,
  fetcher: () => Promise<T>,
  subscribe?: (refresh: () => void) => () => void,
) {
  // Seen before in this session: draw it on the very first frame.
  const [initial] = useState(() => readScreenCache<T>(key));
  const [data, setData] = useState<T | undefined>(initial);
  const [state, setState] = useState<"loading" | "ready" | "error">(
    initial === undefined ? "loading" : "ready",
  );
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const source = useRef({ key, fetcher, subscribe });
  source.current = { key, fetcher, subscribe };
  const focused = useRef(false),
    version = useRef(0);
  const lastKey = useRef<string | undefined>(
    initial === undefined ? undefined : key,
  );
  const loadedKey = useRef<string | undefined>(
    initial === undefined ? undefined : key,
  );
  const refresh = useCallback(async (silent = false) => {
    if (!focused.current) return;
    const ticket = ++version.current;
    const requested = source.current;
    const current = () =>
      focused.current &&
      ticket === version.current &&
      requested.key === source.current.key;
    if (!silent && loadedKey.current !== requested.key) setState("loading");
    setRefreshing(true);
    const since = screenCacheGeneration();
    try {
      const result = await requested.fetcher();
      writeScreenCache(requested.key, result, since);
      if (!current()) return;
      loadedKey.current = requested.key;
      setData(result);
      setError("");
      setState("ready");
    } catch (e) {
      reportBackendFailure("query");
      if (current()) {
        setError(
          e instanceof Error ? e.message : "Check your connection and retry.",
        );
        setState(loadedKey.current === requested.key ? "ready" : "error");
      }
    } finally {
      if (current()) setRefreshing(false);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      let silent = false;
      if (lastKey.current !== key) {
        lastKey.current = key;
        // Seen before in this session: show it at once, refresh behind it.
        const known = readScreenCache<T>(key);
        if (known !== undefined) {
          loadedKey.current = key;
          setData(known);
          setError("");
          setState("ready");
          silent = true;
        } else {
          loadedKey.current = undefined;
          setData(undefined);
        }
      }
      void refresh(silent);
      const reload = () => void refresh(true);
      const stop = source.current.subscribe?.(reload);
      const app = AppState.addEventListener("change", (state) => {
        if (state === "active") reload();
      });
      const timer = setInterval(() => {
        if (AppState.currentState === "active") reload();
      }, 30_000);
      return () => {
        focused.current = false;
        ++version.current;
        stop?.();
        app.remove();
        clearInterval(timer);
      };
    }, [key, refresh]),
  );
  /** Show a change right away, before the server confirms it. */
  const patch = useCallback((change: (current: T) => T) => {
    setData((current) => {
      if (current === undefined) return current;
      const next = change(current);
      writeScreenCache(source.current.key, next);
      return next;
    });
  }, []);
  const same = lastKey.current === key;
  return {
    patch,
    data: same ? data : undefined,
    state: same ? state : ("loading" as const),
    error: same ? error : "",
    refreshing,
    refresh,
  };
}
