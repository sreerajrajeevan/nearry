import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { pathToFileURL } from "node:url";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Fixture = {
  calls: { name: string; options?: any }[];
  settingsSatisfied: boolean;
  lastKnown: { coords: { latitude: number; longitude: number } } | null;
};

async function loadLocation(fixture: Fixture) {
  (globalThis as any).__nearryLocationFixture = fixture;
  const directory = await mkdtemp(join(tmpdir(), "nearry-location-test-"));
  const expoLocation = `
    const f = () => globalThis.__nearryLocationFixture;
    export const Accuracy = { Balanced: 3 };
    export const getForegroundPermissionsAsync = async () => ({ status: "granted" });
    export const requestForegroundPermissionsAsync = async () => ({ status: "granted" });
    export const getCurrentPositionAsync = async (options) => {
      f().calls.push({ name: "current", options });
      // Android shows Google's "Location Accuracy" dialog unless told not to.
      if (!f().settingsSatisfied && options?.mayShowUserSettingsDialog !== false)
        f().calls.push({ name: "dialog" });
      if (!f().settingsSatisfied)
        throw new Error("Location request failed due to unsatisfied device settings");
      return { coords: { latitude: 12.9, longitude: 77.6 } };
    };
    export const getLastKnownPositionAsync = async (options) => {
      f().calls.push({ name: "lastKnown", options });
      return f().lastKnown;
    };`;
  try {
    const result = await build({
      entryPoints: ["src/services/location.ts"],
      bundle: true,
      write: false,
      platform: "node",
      format: "esm",
      tsconfigRaw: {},
      plugins: [
        {
          name: "native-fixture",
          setup(b) {
            b.onResolve({ filter: /^expo-location$/ }, (args) => ({
              path: args.path,
              namespace: "fixture",
            }));
            b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
              contents: expoLocation,
              loader: "js",
            }));
          },
        },
      ],
    });
    const file = join(directory, "location.mjs");
    await writeFile(file, result.outputFiles[0].text);
    return await import(pathToFileURL(file).href);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

test("silent location refresh never opens the Location Accuracy dialog", async () => {
  const fixture: Fixture = {
    calls: [],
    settingsSatisfied: false,
    lastKnown: { coords: { latitude: 11.87, longitude: 75.37 } },
  };
  const location = await loadLocation(fixture);
  // The app refreshes every time it returns to the foreground; dismissing the
  // dialog brings it back, so a dialog here loops until the user gives in.
  for (let i = 0; i < 3; i++) await location.getPositionIfAllowed();
  assert.equal(fixture.calls.filter((c) => c.name === "dialog").length, 0);
  for (const call of fixture.calls.filter((c) => c.name === "current"))
    assert.equal(call.options.mayShowUserSettingsDialog, false);
});

test("silent refresh falls back to the last known position", async () => {
  const fixture: Fixture = {
    calls: [],
    settingsSatisfied: false,
    lastKnown: { coords: { latitude: 11.87, longitude: 75.37 } },
  };
  const location = await loadLocation(fixture);
  assert.deepEqual(await location.getPositionIfAllowed(), {
    latitude: 11.87,
    longitude: 75.37,
  });
  fixture.lastKnown = null;
  assert.equal(await location.getPositionIfAllowed(), null);
});

test("silent refresh uses a fresh fix when location settings allow it", async () => {
  const fixture: Fixture = {
    calls: [],
    settingsSatisfied: true,
    lastKnown: null,
  };
  const location = await loadLocation(fixture);
  assert.deepEqual(await location.getPositionIfAllowed(), {
    latitude: 12.9,
    longitude: 77.6,
  });
});

test("tapping 'use my location' may still ask once to turn on accuracy", async () => {
  const fixture: Fixture = {
    calls: [],
    settingsSatisfied: false,
    lastKnown: null,
  };
  const location = await loadLocation(fixture);
  assert.equal(await location.getCurrentPosition(), null);
  assert.equal(fixture.calls.filter((c) => c.name === "dialog").length, 1);
});

test("'use my location' answers at once from a recent position", async () => {
  const fixture: Fixture = {
    calls: [],
    settingsSatisfied: true,
    lastKnown: { coords: { latitude: 11.87, longitude: 75.37 } },
  };
  const location = await loadLocation(fixture);
  assert.deepEqual(await location.getCurrentPosition(), {
    latitude: 11.87,
    longitude: 75.37,
  });
  // No wait for a fresh fix when the phone already knows where it is.
  assert.equal(fixture.calls.filter((c) => c.name === "current").length, 0);
  const lastKnown = fixture.calls.find((c) => c.name === "lastKnown");
  assert.ok(lastKnown.options.maxAge <= 5 * 60_000);
  assert.ok(lastKnown.options.requiredAccuracy <= 500);
});

test("'use my location' gets a fresh fix when there is no recent one", async () => {
  const fixture: Fixture = {
    calls: [],
    settingsSatisfied: true,
    lastKnown: null,
  };
  const location = await loadLocation(fixture);
  assert.deepEqual(await location.getCurrentPosition(), {
    latitude: 12.9,
    longitude: 77.6,
  });
});
