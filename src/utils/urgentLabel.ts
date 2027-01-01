import type { PlanDetails } from "./planComposer";

// Keep in step with the alert titles in migration 00092.
const NEEDED: Partial<Record<NonNullable<PlanDetails["activity"]>, string>> = {
  football: "Players needed",
  cricket: "Players needed",
  badminton: "Players needed",
  tennis: "Players needed",
  gym: "Gym partner needed",
  running: "Running partner needed",
  cycling: "Riders needed",
  ride: "Co-riders needed",
  coffee: "Coffee company needed",
  food: "Food company needed",
  movies: "Movie company needed",
  walk: "Walking company needed",
};
/** What an urgent plan is short of, worded for its category. */
export const urgentLabel = (activity?: PlanDetails["activity"]) =>
  (activity && NEEDED[activity]) ?? "People needed";
