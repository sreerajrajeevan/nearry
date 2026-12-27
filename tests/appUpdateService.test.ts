import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function fixture(platform: string, storeUrl?: string) {
  const state = {
    platform,
    rpc: 0,
    native: 0,
    links: [] as string[],
    fail: false,
  };
  (globalThis as any).__nearryUpdateFixture = state;
  const mocks: Record<string, string> = {
    "react-native": `const f=()=>globalThis.__nearryUpdateFixture;
      export const Platform={get OS(){return f().platform}};
      export const Linking={openURL:async url=>{if(f().fail)throw new Error('offline');f().links.push(url)}};`,
    "@react-native-async-storage/async-storage": `export default {getItem:async()=>null,setItem:async()=>{}};`,
    "expo-application": `export const nativeBuildVersion='1';`,
    "./supabase": `export const getSupabase=()=>({rpc:async()=>{globalThis.__nearryUpdateFixture.rpc++;return {data:{min_version_code:2,message:'Update'}}}});`,
    "expo-in-app-updates": `export const startUpdate=async()=>{globalThis.__nearryUpdateFixture.native++;throw new Error('unavailable')};`,
  };
  const dir = await mkdtemp(join(tmpdir(), "nearry-update-test-"));
  try {
    const output = await build({
      entryPoints: ["src/services/appUpdate.ts"],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      tsconfigRaw: {},
      define: {
        __DEV__: "false",
        "process.env.EXPO_PUBLIC_IOS_APP_STORE_URL": storeUrl
          ? JSON.stringify(storeUrl)
          : "undefined",
      },
      plugins: [
        {
          name: "native-fixtures",
          setup(b) {
            b.onResolve({ filter: /.*/ }, (a) =>
              a.path in mocks
                ? { path: a.path, namespace: "fixture" }
                : undefined,
            );
            b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
              contents: mocks[a.path],
              loader: "js",
            }));
          },
        },
      ],
    });
    const path = join(dir, "update.mjs");
    await writeFile(path, output.outputFiles[0].text);
    return { state, service: await import(pathToFileURL(path).href) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("unconfigured iPhone updates cannot lock the app even if the server minimum is higher", async () => {
  const { state, service } = await fixture("ios");
  assert.deepEqual(await service.checkRequiredUpdate(), {
    required: false,
    message: "",
  });
  assert.equal(state.rpc, 0);
  assert.equal(state.native, 0);
});

test("configured iPhone updates open Apple's URL without loading Android update code", async () => {
  const url = "https://apps.apple.com/app/id1234567890";
  const { state, service } = await fixture("ios", url);
  assert.equal((await service.checkRequiredUpdate()).required, true);
  await service.openRequiredUpdate();
  assert.deepEqual(state.links, [url]);
  assert.equal(state.native, 0);
  state.fail = true;
  await assert.rejects(service.openRequiredUpdate(), /offline/);
});

test("Android's required update still falls back to Google Play when native updating fails", async () => {
  const { state, service } = await fixture("android");
  assert.equal((await service.checkRequiredUpdate()).required, true);
  await service.openRequiredUpdate();
  assert.equal(state.links.length, 1);
  assert.match(state.links[0], /play.google.com/);
});
