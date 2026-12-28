// Keep native linking and React Native code generation in agreement.
// Expo's iOS exclude list alone does not exclude Fabric component providers.
module.exports = {
  dependencies: {
    "react-native-google-mobile-ads": { platforms: { ios: null } },
    "expo-in-app-updates": { platforms: { ios: null } },
  },
};
