import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { photoImportError } from "../src/utils/photoImportError";

const require = createRequire(import.meta.url);
const {
  patchImagePickerSource,
  patchImageUtilsSource,
} = require("../plugins/withIosImagePickerFallback.js");

test("iOS photo fix applies to the installed native loader and is safe across repeated prebuilds", () => {
  const source = readFileSync(
    require.resolve("expo-image-picker/ios/NSItemProvider+Async.swift"),
    "utf8",
  );
  const patched = patchImagePickerSource(source, "17.0.11");
  assert.equal(patchImagePickerSource(patched, "17.0.11"), patched);
  assert.equal(patched.match(/func loadImageDataRepresentation\(/g)?.length, 1);
  assert.equal(
    patched.match(/internal func nearryLoadImageData\(/g)?.length,
    1,
  );
  // The existing generic object loader is retained for the decoded-image fallback.
  assert.match(patched, /func loadObject\(ofClass objectClass:/);
  assert.match(patched, /canLoadObject\(ofClass: UIImage.self\)/);
});

test("the selected fallback bytes determine the extension and MIME type, not the unavailable original representation", () => {
  const source = readFileSync(
    require.resolve("expo-image-picker/ios/ImageUtils.swift"),
    "utf8",
  );
  const patched = patchImageUtilsSource(source);
  assert.match(patched, /CGImageSourceGetType\(source\)/);
  assert.equal(patchImageUtilsSource(patched), patched);
  assert.throws(
    () => patchImageUtilsSource("import Foundation"),
    /Could not locate/,
  );
});

test("dependency upgrades or a changed loader fail visibly instead of silently skipping the native photo fix", () => {
  assert.throws(
    () => patchImagePickerSource("", "18.0.0"),
    /Review the iOS photo import patch/,
  );
  assert.throws(
    () => patchImagePickerSource("import Foundation", "17.0.11"),
    /Could not locate/,
  );
  assert.throws(
    () => patchImagePickerSource("// Nearry image import fallback:", "17.0.11"),
    /out of date/,
  );
});

test("unreadable iPhone photo errors show recovery guidance without the raw native diagnostic", () => {
  for (const diagnostic of [
    "Failed to read picked image → Caused by: Cannot load representation of type public.jpeg",
    "Cannot load representation of type public.heic",
    "FailedCreatingUIImage",
  ]) {
    const error = photoImportError(new Error(diagnostic));
    assert(error instanceof Error);
    assert.match(error.message, /iCloud/);
    assert.doesNotMatch(error.message, /public\.|FailedCreating|Caused by/);
  }
});

test("unrelated picker errors and cancellation are not replaced with misleading format guidance", () => {
  for (const error of [
    new Error("Camera permission denied"),
    new Error("User cancelled"),
  ]) {
    assert.equal(photoImportError(error), error);
  }
});
