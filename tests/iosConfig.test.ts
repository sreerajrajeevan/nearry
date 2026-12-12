import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const app = JSON.parse(readFileSync("app.json", "utf8")).expo;
const plugin = (name: string) => {
  const entry = app.plugins.find(
    (p: unknown) => p === name || (Array.isArray(p) && p[0] === name),
  );
  assert.ok(entry, `${name} plugin missing`);
  return Array.isArray(entry) ? (entry[1] ?? {}) : {};
};

test("iOS build declares no special encryption and offers Sign in with Apple", () => {
  assert.equal(app.ios.config?.usesNonExemptEncryption, false);
  assert.equal(app.ios.usesAppleSignIn, true);
  plugin("expo-apple-authentication");
  assert.equal(app.ios.bundleIdentifier, "com.nearry.app");
});

test("iOS asks only for what the app uses, with specific reasons", () => {
  const location = plugin("expo-location");
  assert.equal(location.locationAlwaysAndWhenInUsePermission, false);
  assert.equal(location.locationAlwaysPermission, false);
  assert.equal(location.isIosBackgroundLocationEnabled, false);
  assert.match(location.locationWhenInUsePermission, /nearby/i);
  assert.equal(plugin("expo-secure-store").faceIDPermission, false);
  const pickerCamera = plugin("expo-image-picker").cameraPermission;
  assert.equal(plugin("expo-camera").cameraPermission, pickerCamera);
  assert.match(pickerCamera, /selfie/i);
  assert.match(pickerCamera, /pass/i);
  assert.match(plugin("expo-image-picker").photosPermission, /photo/i);
});

test("iOS privacy manifest lists required-reason APIs and no tracking", () => {
  const manifest = app.ios.privacyManifests;
  assert.equal(manifest.NSPrivacyTracking, false);
  const reasons = new Map<string, string[]>(
    manifest.NSPrivacyAccessedAPITypes.map(
      (t: {
        NSPrivacyAccessedAPIType: string;
        NSPrivacyAccessedAPITypeReasons: string[];
      }) => [t.NSPrivacyAccessedAPIType, t.NSPrivacyAccessedAPITypeReasons],
    ),
  );
  for (const [type, reason] of [
    ["NSPrivacyAccessedAPICategoryUserDefaults", "CA92.1"],
    ["NSPrivacyAccessedAPICategoryFileTimestamp", "C617.1"],
    ["NSPrivacyAccessedAPICategorySystemBootTime", "35F9.1"],
    ["NSPrivacyAccessedAPICategoryDiskSpace", "E174.1"],
  ])
    assert.ok(reasons.get(type)?.includes(reason), `${type} ${reason}`);
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

test("custom screens before a permission prompt say Continue, not Allow", () => {
  const offenders = sources("src").filter((f) =>
    /title="Allow/.test(readFileSync(f, "utf8")),
  );
  assert.deepEqual(offenders, []);
});
