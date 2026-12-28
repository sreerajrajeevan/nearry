import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test(
  "iOS Fabric provider never registers views from the excluded advertising SDK",
  { timeout: 30000 },
  () => {
    const output = mkdtempSync(join(tmpdir(), "nearry-ios-codegen-"));
    try {
      const result = spawnSync(
        process.execPath,
        [
          "node_modules/react-native/scripts/generate-codegen-artifacts.js",
          "-p",
          ".",
          "-t",
          "ios",
          "-o",
          output,
        ],
        { encoding: "utf8", timeout: 25000 },
      );
      assert.equal(result.status, 0, result.stderr || result.stdout);
      const provider = readFileSync(
        join(output, "build/generated/ios/RCTThirdPartyComponentsProvider.mm"),
        "utf8",
      );
      assert.doesNotMatch(provider, /RNGoogleMobileAds/);
      // Ensure a missing/empty generated provider cannot pass this check.
      assert.match(provider, /RNDateTimePicker/);
      assert.match(provider, /RNCSafeAreaProvider/);
      assert.match(provider, /RNSScreen/);
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  },
);
