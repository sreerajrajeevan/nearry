import React from "react";
import { Platform, StyleProp, View, ViewStyle } from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

/**
 * Safe area for full-screen modals. On iPhone the native SafeAreaView can get
 * no insets inside a Modal, putting buttons under the status bar, so the app's
 * own insets are applied as padding there.
 */
export function ModalSafeArea({
  style,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  if (Platform.OS !== "ios")
    return <SafeAreaView style={style}>{children}</SafeAreaView>;
  return (
    <View
      style={[
        style,
        {
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      {children}
    </View>
  );
}
