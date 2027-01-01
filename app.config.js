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
  // AdMob app IDs aren't secret. Until the real ones are set (repository
  // variables ADMOB_ANDROID_APP_ID / ADMOB_IOS_APP_ID), Google's sample IDs
  // keep the build working; ads stay off unless the admin console turns them on.
  const admob = (name, fallback) => {
    const value = process.env[name]?.trim();
    if (value && !/^ca-app-pub-\d{16}~\d{10}$/.test(value))
      throw new Error(name + " must look like ca-app-pub-1234567890123456~1234567890.");
    return value || fallback;
  };
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      [
        "react-native-google-mobile-ads",
        {
          androidAppId: admob(
            "ADMOB_ANDROID_APP_ID",
            "ca-app-pub-3940256099942544~3347511713",
          ),
          iosAppId: admob(
            "ADMOB_IOS_APP_ID",
            "ca-app-pub-3940256099942544~1458002511",
          ),
          // Nothing ad-related starts until ads are switched on and consent is handled.
          delayAppMeasurementInit: true,
        },
      ],
      "@react-native-community/datetimepicker",
      // Plans around you: Bluetooth permissions only when the feature is on.
      "./plugins/withNearbyBle",
      // Retry readable representations of the selected iPhone photo before
      // failing when Photos cannot provide its first advertised JPEG/HEIC.
      "./plugins/withIosImagePickerFallback",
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
