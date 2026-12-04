module.exports = ({ config }) => {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  const configuredId = config.extra?.eas?.projectId;
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON?.trim();
  // Set by the Play release workflow; EAS builds manage versionCode remotely.
  const versionCodeText = process.env.ANDROID_VERSION_CODE?.trim();
  const versionCode = versionCodeText ? Number(versionCodeText) : undefined;
  if (
    versionCodeText &&
    !(
      Number.isInteger(versionCode) &&
      versionCode > 0 &&
      versionCode < 2100000000
    )
  )
    throw new Error("ANDROID_VERSION_CODE must be a positive whole number.");
  if (projectId && configuredId && projectId !== configuredId)
    throw new Error(
      "EAS project IDs disagree. Use the same project for builds and push notifications.",
    );
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      "@react-native-community/datetimepicker",
      // Plans around you: Bluetooth permissions only when the feature is on.
      "./plugins/withNearbyBle",
      // Uploads source maps for readable crash traces. Only with a Sentry
      // token: without one the upload step would fail the build. Crash
      // reporting itself works either way (the SDK is autolinked).
      ...(process.env.SENTRY_AUTH_TOKEN?.trim()
        ? ["@sentry/react-native/expo"]
        : []),
    ],
    android: {
      ...config.android,
      ...(googleServicesFile && { googleServicesFile }),
      ...(versionCode && { versionCode }),
    },
    ...(projectId && {
      extra: { ...config.extra, eas: { ...config.extra?.eas, projectId } },
    }),
  };
};
