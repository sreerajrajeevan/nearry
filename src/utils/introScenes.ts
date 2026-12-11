import type { IconName } from "../components/Icon";

/** One item in an intro scene, positioned by its centre (percent of card). */
export type IntroBadge =
  | { kind: "icon"; icon: IconName; x: number; y: number; main?: boolean }
  | { kind: "avatar"; initials: string; x: number; y: number }
  | {
      kind: "chip";
      icon: IconName;
      label: string;
      x: number;
      y: number;
      amber?: boolean;
    };

export type IntroRole = "personal" | "business";

/** The three intro slides for each account type, in order. */
export const INTRO_SCENES: Record<IntroRole, IntroBadge[][]> = {
  personal: [
    [
      { kind: "icon", icon: "map-pin", x: 50, y: 50, main: true },
      { kind: "icon", icon: "dribbble", x: 22, y: 26 },
      { kind: "icon", icon: "coffee", x: 78, y: 24 },
      { kind: "icon", icon: "music", x: 20, y: 76 },
      { kind: "icon", icon: "compass", x: 80, y: 76 },
    ],
    [
      { kind: "avatar", initials: "AK", x: 32, y: 30 },
      { kind: "avatar", initials: "RM", x: 68, y: 30 },
      { kind: "chip", icon: "send", label: "Request to join", x: 50, y: 58 },
      { kind: "icon", icon: "check", x: 50, y: 84, main: true },
    ],
    [
      {
        kind: "chip",
        icon: "percent",
        label: "-20%",
        x: 50,
        y: 48,
        amber: true,
      },
      { kind: "icon", icon: "coffee", x: 22, y: 24 },
      { kind: "icon", icon: "activity", x: 78, y: 24 },
      { kind: "icon", icon: "shopping-bag", x: 50, y: 82 },
    ],
  ],
  business: [
    [
      { kind: "icon", icon: "briefcase", x: 50, y: 50, main: true },
      { kind: "icon", icon: "user", x: 20, y: 28 },
      { kind: "icon", icon: "user", x: 80, y: 30 },
      { kind: "icon", icon: "user", x: 50, y: 84 },
    ],
    [
      { kind: "icon", icon: "heart", x: 26, y: 30 },
      { kind: "icon", icon: "star", x: 74, y: 30 },
      { kind: "chip", icon: "zap", label: "New visitor", x: 50, y: 62 },
    ],
    [
      {
        kind: "chip",
        icon: "percent",
        label: "-15% today",
        x: 50,
        y: 48,
        amber: true,
      },
      { kind: "icon", icon: "gift", x: 24, y: 24 },
      { kind: "icon", icon: "clock", x: 76, y: 80 },
    ],
  ],
};

/** Pop-in delay for the nth badge, in ms. */
export const popDelay = (index: number) => index * 150;
