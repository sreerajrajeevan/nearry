import { ageFromBirthday } from "./onboarding";
import { isValidBusinessName } from "./validation";

/** One question per screen. The order here is the order people see. */
export type OnboardingStepId =
  | "name"
  | "birthday"
  | "gender"
  | "photo"
  | "interests"
  | "free"
  | "area"
  | "businessName"
  | "category"
  | "rules";
type Role = "personal" | "business";

const PERSONAL: readonly OnboardingStepId[] = [
  "name",
  "birthday",
  "gender",
  "photo",
  "interests",
  "free",
  "area",
  "rules",
];
const BUSINESS: readonly OnboardingStepId[] = [
  "name",
  "businessName",
  "category",
  "area",
  "rules",
];

export function onboardingSteps(role: Role): readonly OnboardingStepId[] {
  return role === "business" ? BUSINESS : PERSONAL;
}

type StepAnswers = {
  name: string;
  dob: string;
  gender?: string;
  businessName: string;
  category: string;
  area: string;
};

/**
 * Why this screen's Continue is disabled, or null when it can move on.
 * Optional screens (photo, interests, free time, a personal area, rules)
 * never block here; the terms checkbox is checked on the rules screen.
 */
export function onboardingStepHint(
  id: OnboardingStepId,
  answers: StepAnswers,
  role: Role,
  savedAge?: number,
): string | null {
  switch (id) {
    case "name": {
      const length = answers.name.trim().length;
      if (length >= 2 && length <= 40) return null;
      return length > 40
        ? "Keep it under 40 characters."
        : role === "business"
          ? "Enter the name of the person we can contact."
          : "Enter at least 2 letters.";
    }
    case "birthday":
      if (!answers.dob)
        return savedAge ? null : "Choose your birthday to continue.";
      return ageFromBirthday(answers.dob) === null
        ? "Enter a valid birthday. Nearry is for ages 18 to 100."
        : null;
    case "gender":
      return ["male", "female", "other"].includes(answers.gender ?? "")
        ? null
        : "Choose one to continue.";
    case "businessName":
      return isValidBusinessName(answers.businessName)
        ? null
        : "Enter your business name (2–80 characters).";
    case "category":
      return answers.category ? null : "Pick the kind of place you run.";
    case "area":
      return role === "business" && !answers.area.trim()
        ? "Choose your business area to continue."
        : null;
    default:
      return null;
  }
}

/** Index of the first screen that still needs an answer, or the last screen. */
export function firstIncompleteStep(
  role: Role,
  answers: StepAnswers,
  savedAge?: number,
): number {
  const steps = onboardingSteps(role);
  const index = steps.findIndex(
    (id) => onboardingStepHint(id, answers, role, savedAge) !== null,
  );
  return index === -1 ? steps.length - 1 : index;
}
