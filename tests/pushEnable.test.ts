import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("turning notifications on doesn't wait for the push token", async () => {
  const directory = await mkdtemp(join(tmpdir(), "nearry-push-enable-"));
  const values = new Map<string, string>();
  const registered: string[] = [];
  let releaseToken: (() => void) | undefined;
  let tokenAsked: (() => void) | undefined;
  let pushEnabled = false;
  const storage = {
    getItem: async (k: string) => values.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      values.set(k, v);
    },
    removeItem: async (k: string) => {
      values.delete(k);
    },
  };
  const db: any = {
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "alice" } } },
      }),
    },
    rpc: async (name: string, args: any) => {
      if (name === "register_push_installation") {
        registered.push(args.p_token);
        return { error: null };
      }
      throw new Error("Unexpected RPC " + name);
    },
  };
  (globalThis as any).__nearryPushEnable = {
    storage,
    db,
    // Expo's push service can take seconds to issue a token.
    token: () =>
      new Promise((resolve) => {
        tokenAsked?.();
        releaseToken = () => resolve({ data: "ExpoPushToken[slow]" });
      }),
    setPushEnabled: async (on: boolean) => {
      pushEnabled = on;
    },
  };
  const mocks: Record<string, string> = {
    "@react-native-async-storage/async-storage":
      "export default globalThis.__nearryPushEnable.storage;",
    "@supabase/supabase-js":
      "export const createClient=()=>globalThis.__nearryPushEnable.db;",
    "expo-crypto": "export const getRandomBytes=n=>new Uint8Array(n).fill(7);",
    "expo-constants":
      "export default {expoConfig:{extra:{eas:{projectId:'test-project'}}}};",
    "expo-device": "export const isDevice=true;",
    "react-native":
      "export const Platform={OS:'android'};export const AppState={currentState:'active'};",
    "expo-notifications":
      "export const requestPermissionsAsync=async()=>({status:'granted'});export const scheduleNotificationAsync=async()=>{};export const setNotificationHandler=()=>{};export const AndroidImportance={DEFAULT:3};export const setNotificationChannelAsync=async()=>{};export const getPermissionsAsync=async()=>({status:'granted'});export const getExpoPushTokenAsync=()=>globalThis.__nearryPushEnable.token();",
    "./authStorage":
      "export const authStorage=globalThis.__nearryPushEnable.storage;",
    "./supabase":
      "export const getSupabase=()=>globalThis.__nearryPushEnable.db;export const isSupabaseConfigured=true;export const isDemoMode=()=>false;",
    "./safety":
      "export const notificationPreferences=async()=>({pushEnabled:true});export const setPushEnabled=(on)=>globalThis.__nearryPushEnable.setPushEnabled(on);",
    "./realtime": "export const multiplexSubscribe=()=>()=>{};",
    "../data/mock": "export const mockNotifications=[];",
  };
  try {
    const result = await build({
      entryPoints: ["src/services/notifications.ts"],
      bundle: true,
      write: false,
      platform: "node",
      format: "esm",
      tsconfigRaw: {},
      define: {
        "process.env.EXPO_PUBLIC_SUPABASE_URL": JSON.stringify(
          "https://push-test.invalid",
        ),
        "process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY":
          JSON.stringify("test-public-key"),
      },
      plugins: [
        {
          name: "native-fixture",
          setup(b) {
            b.onResolve({ filter: /.*/ }, (args) =>
              args.path in mocks
                ? { path: args.path, namespace: "fixture" }
                : undefined,
            );
            b.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
              contents: mocks[args.path],
              loader: "js",
            }));
          },
        },
      ],
    });
    const file = join(directory, "push.mjs");
    await writeFile(file, result.outputFiles[0].text);
    const push = await import(pathToFileURL(file).href);
    const asked = new Promise<void>((r) => {
      tokenAsked = r;
    });
    const enabled = push.enablePushNotifications("alice");
    await asked;
    // The token is still pending, but the switch is already on.
    const outcome = await Promise.race([
      enabled.then(() => "done"),
      new Promise((r) => setTimeout(() => r("waiting"), 200)),
    ]);
    assert.equal(outcome, "done");
    assert.equal(pushEnabled, true);
    assert.deepEqual(registered, []);
    // Registration still finishes in the background.
    releaseToken!();
    for (let i = 0; i < 50 && registered.length === 0; i++)
      await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(registered, ["ExpoPushToken[slow]"]);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
});
