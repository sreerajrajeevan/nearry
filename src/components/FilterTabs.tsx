import React from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from "react-native";
import { colors, typography, spacing, weight } from "../theme";
import { Icon, IconName } from "./Icon";

type Option<T extends string> = { key: T; label: string; icon?: IconName };
type Props<T extends string> = {
  options: Option<T>[];
  selected: T | null;
  onSelect: (key: T) => void;
  label: string;
  /** One row that scrolls sideways instead of wrapping (for many tabs). */
  scroll?: boolean;
};

export function FilterTabs<T extends string>({
  options,
  selected,
  onSelect,
  label,
  scroll,
}: Props<T>) {
  const tabs = (
    <View
      style={[styles.tabs, scroll && styles.row]}
      accessibilityRole="tablist"
      accessibilityLabel={label}
    >
      {options.map((option) => {
        const active = option.key === selected;
        return (
          <TouchableOpacity
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            aria-selected={active}
            onPress={() => onSelect(option.key)}
            activeOpacity={0.65}
            style={[styles.tab, active && styles.active]}
          >
            {option.icon && (
              <Icon
                name={option.icon}
                size={15}
                color={active ? colors.onGold : colors.textDim}
              />
            )}
            <Text style={[styles.label, active && styles.activeLabel]}>
              {option.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
  if (!scroll) return tabs;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
    >
      {tabs}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  row: { flexWrap: "nowrap", paddingRight: spacing.lg },
  scroller: {
    flexGrow: 0,
    marginHorizontal: -spacing.lg,
    paddingLeft: spacing.lg,
  },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.card,
  },
  active: { backgroundColor: colors.goldSoft, borderColor: colors.goldDeep },
  label: { ...typography.bodySmall, color: colors.textDim },
  activeLabel: { color: colors.onGold, ...weight("500") },
});
