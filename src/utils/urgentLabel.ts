import type { PlanDetails } from "./planComposer";

// Keep in step with the alert titles in migration 00092.
const NEEDED: Partial<Record<NonNullable<PlanDetails["activity"]>, string>> = {
  football: "Players needed",
  cricket: "Players needed",
  badminton: "Players needed",
  tennis: "Players needed",
  cycling: "Riders needed",
  ride: "Co-riders needed",
};
/** What an urgent plan is short of, worded for its category. */
export const urgentLabel = (activity?: PlanDetails["activity"]) =>
  (activity && NEEDED[activity]) ?? "People needed";
