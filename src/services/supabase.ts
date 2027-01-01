import { createSignInFetch } from "./signInTransport";
import {
  createClient,
  SupabaseClient,
  SupportedStorage,
} from "@supabase/supabase-js";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * True when real Supabase credentials are present.
 * When false, real auth/data calls throw — the app must use explicit demo mode.
 */
export const isSupabaseConfigured = url.length > 0 && anonKey.length > 0;

let client: SupabaseClient | null = null;
let authStorage: SupportedStorage | undefined;
export const authStorageKey = `sb-${url ? new URL(url).hostname.split(".")[0] : "nearry"}-auth-token`;
export async function clearPersistedAuth() {
  if (!authStorage) throw new Error("Sign-in storage is unavailable.");
  for (const key of [
    authStorageKey,
    `${authStorageKey}-code-verifier`,
    `${authStorageKey}-user`,
  ])
    await authStorage.removeItem(key);
}
/** Set the platform storage adapter before the first auth/data operation. */
export function configureAuthStorage(storage: SupportedStorage) {
  if (authStorage === storage) return;
  if (client)
    throw new Error(
      "Auth storage must be configured before creating the client.",
    );
  authStorage = storage;
}

/**
 * Explicit demo mode. When on, services serve mock data. This is only ever
 * set from AuthContext.enterDemoMode() — i.e. the user explicitly chose the
 * demo. Real auth/data paths never consult it as a fallback.
 */
let demoMode = false;
let demoBusiness = false;
export function setDemoMode(on: boolean, role?: "personal" | "business") {
  demoMode = on;
  demoBusiness = on && role === "business";
}
export function isDemoMode() {
  return demoMode;
}
/** The demo is being viewed as the sample business (Studio Nine). */
export function isBusinessDemo() {
  return demoMode && demoBusiness;
}

/** Returns the shared client, or null when the backend is not configured. */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(url, anonKey, {
      global: { fetch: createSignInFetch(url) },
      auth: {
        storage: authStorage,
        storageKey: authStorageKey,
        persistSession: true,
        autoRefreshToken: true,
        // In React Native the OAuth redirect is handled manually via
        // expo-web-browser; never let the client swallow the URL.
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    });
  }
  return client;
}

/**
 * Returns the configured client, or throws a clear error.
 * Real auth/data paths must call this — never silently fall back to mock.
 */
export function requireSupabase(): SupabaseClient {
  const supabase = getSupabase();
  if (!supabase) {
    throw new Error(
      "Backend not configured. Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, or use demo mode.",
    );
  }
  return supabase;
}
