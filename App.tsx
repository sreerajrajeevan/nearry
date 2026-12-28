import { CardDistanceProvider } from "./src/store/CardDistanceContext";
import { UnreadProvider } from "./src/store/UnreadContext";
import { navigationRef } from "./src/navigation/navigationRef";
import React, { useEffect, useState } from "react";
import { AppState, View, StyleSheet } from "react-native";
import { NavigationContainer, DefaultTheme } from "@react-navigation/native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { useAssets } from "expo-asset";
import * as SplashScreen from "expo-splash-screen";
import Feather from "@expo/vector-icons/Feather";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from "@expo-google-fonts/plus-jakarta-sans";
import { AuthProvider, useAuth } from "./src/store/AuthContext";
import { AdsProvider } from "./src/store/AdsContext";
import { RootNavigator } from "./src/navigation/RootNavigator";
import { BRAND_ASSETS } from "./src/components/BrandLogo";
import { StartupSplash } from "./src/components/StartupSplash";
import { colors } from "./src/theme";
import { MotionProvider } from "./src/store/MotionContext";
import { ToastProvider } from "./src/store/ToastContext";
import { AppAlertHost } from "./src/components/AppAlertHost";
import { UpdateGate } from "./src/components/UpdateGate";
import { AppErrorBoundary } from "./src/components/AppErrorBoundary";
import { configureDiagnostics } from "./src/services/diagnostics";
import { noteAppState } from "./src/services/signInTransport";
import {
  initMonitoring,
  trackScreen,
  trackNavigation,
  reportError,
  wrapMonitoring,
} from "./src/services/monitoring";

// Before anything renders, so start-up crashes are caught too.
initMonitoring();
configureDiagnostics(reportError);
AppState.addEventListener("change", noteAppState);

// Hold the native brand artwork until React has laid out its matching launch frame.
void SplashScreen.preventAutoHideAsync().catch(() => {});
const navTheme = {
  ...DefaultTheme,
  dark: false,
  colors: {
    ...DefaultTheme.colors,
    background: colors.background,
    card: colors.background,
    text: colors.text,
    border: colors.border,
    primary: colors.accent,
    notification: colors.accent,
  },
};

function AppShell({ resourcesReady }: { resourcesReady: boolean }) {
  const { bootstrapping, profileLoading, demoMode, refreshProfile } = useAuth();
  const [laidOut, setLaidOut] = useState(false);
  const [nativeHidden, setNativeHidden] = useState(false);
  const [launchVisible, setLaunchVisible] = useState(true);
  useEffect(() => {
    if (!laidOut || !resourcesReady) return;
    let active = true;
    void SplashScreen.hideAsync()
      .catch(() => {})
      .finally(() => {
        if (active) setNativeHidden(true);
      });
    return () => {
      active = false;
    };
  }, [laidOut, resourcesReady]);
  const ready =
    resourcesReady && !bootstrapping && (demoMode || !profileLoading);
  return (
    <View style={styles.canvas} onLayout={() => setLaidOut(true)}>
      <View style={styles.app}>
        {resourcesReady && (
          <View
            style={styles.content}
            accessibilityElementsHidden={launchVisible}
            importantForAccessibility={
              launchVisible ? "no-hide-descendants" : "auto"
            }
            pointerEvents={launchVisible ? "none" : "auto"}
          >
            <NavigationContainer
              theme={navTheme}
              ref={navigationRef}
              onReady={() => trackNavigation(navigationRef)}
              onStateChange={() =>
                trackScreen(navigationRef.getCurrentRoute()?.name)
              }
            >
              <RootNavigator />
            </NavigationContainer>
          </View>
        )}
        {launchVisible && (
          <StartupSplash
            active={nativeHidden}
            ready={ready}
            onFinish={() => {
              setLaunchVisible(false);
              console.info("[Nearry startup] Ready");
            }}
            onRetry={() => void refreshProfile().catch(() => {})}
          />
        )}
      </View>
    </View>
  );
}

function App() {
  const [fontsLoaded, fontError] = useFonts({
    ...Feather.font,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const [assets, assetError] = useAssets(BRAND_ASSETS);
  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        <MotionProvider>
          <StatusBar style="dark" />
          <ToastProvider>
            <AuthProvider>
              <UnreadProvider>
                <CardDistanceProvider>
                  <AdsProvider>
                    <AppShell
                      resourcesReady={
                        !!(fontsLoaded || fontError) && !!(assets || assetError)
                      }
                    />
                  </AdsProvider>
                </CardDistanceProvider>
              </UnreadProvider>
            </AuthProvider>
          </ToastProvider>
          <AppAlertHost />
          <UpdateGate />
        </MotionProvider>
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}
const styles = StyleSheet.create({
  content: { flex: 1 },
  canvas: { flex: 1, backgroundColor: colors.background },
  app: { flex: 1, width: "100%", maxWidth: 720, alignSelf: "center" },
});

export default wrapMonitoring(App);
