const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("@expo/config-plugins");

const marker = "// Nearry image import fallback:";
const method = fs
  .readFileSync(
    path.join(__dirname, "ios/ImagePickerDataMethod.swift.txt"),
    "utf8",
  )
  .trimEnd();
const helper = fs
  .readFileSync(path.join(__dirname, "ios/ImageDataFallback.swift"), "utf8")
  .replace(/^import Foundation\s*/, "")
  .trimEnd();

function patchImagePickerSource(source, version) {
  // Fail visibly when upgrading the dependency rather than silently shipping
  // the old, incompatible patch against a different native implementation.
  if (version !== "17.0.11") {
    throw new Error(
      "Review the iOS photo import patch for expo-image-picker " + version,
    );
  }
  if (source.includes(marker)) {
    if (!source.includes(method) || !source.includes(helper)) {
      throw new Error(
        "The iOS photo import patch is out of date; reinstall dependencies.",
      );
    }
    return source;
  }
  const signature =
    "  func loadImageDataRepresentation() async throws -> Data {";
  const start = source.indexOf(signature);
  if (start < 0 || source.indexOf(signature, start + 1) >= 0) {
    throw new Error(
      "Could not locate the iOS image data loader to apply the photo fix.",
    );
  }
  let depth = 1;
  let end = start + signature.length;
  while (depth && end < source.length) {
    if (source[end] === "{") depth++;
    else if (source[end] === "}") depth--;
    end++;
  }
  if (depth) throw new Error("Could not read the iOS image data loader.");
  return (
    "import UIKit\nimport UniformTypeIdentifiers\n" +
    source.slice(0, start) +
    method +
    source.slice(end) +
    "\n" +
    helper +
    "\n"
  );
}

function patchImageUtilsSource(source) {
  const original =
    "    let preferredFormat = itemProvider.registeredTypeIdentifiers.first";
  const replacement = [
    "    // Nearry: use the bytes actually loaded, not the unavailable advertised format.",
    "    var preferredFormat = itemProvider.registeredTypeIdentifiers.first",
    "    if let source = CGImageSourceCreateWithData(rawData as CFData, nil),",
    "      let actualType = CGImageSourceGetType(source) {",
    "      preferredFormat = actualType as String",
    "    }",
  ].join("\n");
  if (source.includes(replacement)) return source;
  if (
    !source.includes(original) ||
    source.indexOf(original) !== source.lastIndexOf(original)
  ) {
    throw new Error(
      "Could not locate the iOS image format detector to apply the photo fix.",
    );
  }
  return source.replace(original, replacement);
}

function withIosImagePickerFallback(config) {
  return withDangerousMod(config, [
    "ios",
    async (cfg) => {
      const packagePath = require.resolve("expo-image-picker/package.json", {
        paths: [cfg.modRequest.projectRoot],
      });
      const { version } = JSON.parse(fs.readFileSync(packagePath, "utf8"));
      const file = path.join(
        path.dirname(packagePath),
        "ios/NSItemProvider+Async.swift",
      );
      const current = fs.readFileSync(file, "utf8");
      const updated = patchImagePickerSource(current, version);
      const utilsFile = path.join(
        path.dirname(packagePath),
        "ios/ImageUtils.swift",
      );
      const currentUtils = fs.readFileSync(utilsFile, "utf8");
      const updatedUtils = patchImageUtilsSource(currentUtils);
      if (updated !== current) fs.writeFileSync(file, updated);
      if (updatedUtils !== currentUtils)
        fs.writeFileSync(utilsFile, updatedUtils);
      return cfg;
    },
  ]);
}

module.exports = withIosImagePickerFallback;
module.exports.patchImagePickerSource = patchImagePickerSource;
module.exports.patchImageUtilsSource = patchImageUtilsSource;
