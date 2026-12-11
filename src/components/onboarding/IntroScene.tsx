import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Icon } from "../Icon";
import { weight } from "../../theme";
import { onboardingColors as c } from "./OnboardingKit";
import {
  INTRO_SCENES,
  IntroBadge,
  IntroRole,
  popDelay,
} from "../../utils/introScenes";

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => live && setReduce(on))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduce,
    );
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** A badge that pops in after its turn, then bobs gently. */
function Badge({
  badge,
  index,
  reduce,
}: {
  badge: IntroBadge;
  index: number;
  reduce: boolean;
}) {
  const pop = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) {
      pop.setValue(1);
      bob.setValue(0);
      return;
    }
    const enter = Animated.sequence([
      Animated.delay(popDelay(index)),
      Animated.spring(pop, {
        toValue: 1,
        friction: 5,
        tension: 140,
        useNativeDriver: true,
      }),
    ]);
    const half = (toValue: number) =>
      Animated.timing(bob, {
        toValue,
        duration: 1500,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      });
    const float = Animated.loop(Animated.sequence([half(1), half(0)]));
    enter.start();
    const start = setTimeout(() => float.start(), 600 + index * 250);
    return () => {
      enter.stop();
      float.stop();
      clearTimeout(start);
    };
  }, [reduce, index, pop, bob]);
  const style = {
    opacity: pop,
    transform: [
      { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
      {
        translateY: bob.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -6],
        }),
      },
    ],
  };
  return (
    <View
      style={[styles.anchor, { left: `${badge.x}%`, top: `${badge.y}%` }]}
      pointerEvents="none"
    >
      <Animated.View style={style}>
        {badge.kind === "icon" ? (
          <View style={[styles.dot, badge.main && styles.main]}>
            <Icon
              name={badge.icon}
              size={badge.main ? 30 : 23}
              color={badge.main ? c.night : c.orange}
            />
          </View>
        ) : badge.kind === "avatar" ? (
          <View style={styles.avatar}>
            <Text style={styles.initials}>{badge.initials}</Text>
          </View>
        ) : (
          <View style={[styles.chip, badge.amber && styles.amber]}>
            <Icon
              name={badge.icon}
              size={15}
              color={badge.amber ? c.night : c.orange}
            />
            <Text style={styles.chipText} numberOfLines={1}>
              {badge.label}
            </Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

/** One ring that slowly swells and fades. */
function Ring({
  size,
  delay,
  reduce,
}: {
  size: number;
  delay: number;
  reduce: boolean;
}) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const half = (toValue: number) =>
      Animated.timing(pulse, {
        toValue,
        duration: 1600,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
      });
    const loop = Animated.loop(Animated.sequence([half(1), half(0)]));
    const start = setTimeout(() => loop.start(), delay);
    return () => {
      clearTimeout(start);
      loop.stop();
    };
  }, [reduce, delay, pulse]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          opacity: pulse.interpolate({
            inputRange: [0, 1],
            outputRange: [0.7, 1],
          }),
          transform: [
            {
              scale: pulse.interpolate({
                inputRange: [0, 1],
                outputRange: [1, 1.07],
              }),
            },
          ],
        },
      ]}
    />
  );
}

/**
 * The picture on an intro slide: simple badges in Nearry colours that pop in
 * one after another and float gently. Still when reduce motion is on.
 */
export function IntroScene({ role, step }: { role: IntroRole; step: number }) {
  const reduce = useReduceMotion();
  const badges = INTRO_SCENES[role][step] ?? INTRO_SCENES[role][0];
  return (
    <LinearGradient
      colors={["#1F2937", c.night]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.card}
      accessible
      accessibilityLabel={`${role} introduction illustration`}
    >
      <Ring size={190} delay={0} reduce={reduce} />
      <Ring size={300} delay={600} reduce={reduce} />
      {badges.map((badge, i) => (
        <Badge
          // A new slide remounts its badges so they pop in again.
          key={`${role}-${step}-${i}`}
          badge={badge}
          index={i}
          reduce={reduce}
        />
      ))}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    height: 340,
    borderRadius: 30,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 27,
  },
  ring: {
    position: "absolute",
    borderWidth: 1,
    borderColor: "rgba(251,191,36,0.32)",
    borderRadius: 999,
  },
  // A wide, zero-height strip centred on the badge's point, so chips keep
  // their text on one line.
  anchor: {
    position: "absolute",
    width: 240,
    marginLeft: -120,
    height: 0,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  dot: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: c.white,
    alignItems: "center",
    justifyContent: "center",
  },
  main: { width: 74, height: 74, borderRadius: 37, backgroundColor: c.bright },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: c.peach,
    borderWidth: 2,
    borderColor: c.white,
    alignItems: "center",
    justifyContent: "center",
  },
  initials: { fontSize: 14, ...weight("700"), color: "#92400E" },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: c.white,
    borderRadius: 40,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  amber: { backgroundColor: c.bright },
  chipText: { fontSize: 13, lineHeight: 18, ...weight("700"), color: c.ink },
});
