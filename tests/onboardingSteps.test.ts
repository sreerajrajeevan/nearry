import assert from "node:assert/strict";
import { test } from "node:test";
import {
  firstIncompleteStep,
  onboardingStepHint,
  onboardingSteps,
} from "../src/utils/onboardingSteps";

const empty = {
  name: "",
  dob: "",
  gender: undefined,
  businessName: "",
  category: "",
  area: "",
};
const adult = "1995-06-15";

test("each signup screen asks one question, in order", () => {
  assert.deepEqual(onboardingSteps("personal"), [
    "name",
    "birthday",
    "gender",
    "photo",
    "interests",
    "free",
    "area",
    "rules",
  ]);
  assert.deepEqual(onboardingSteps("business"), [
    "name",
    "businessName",
    "category",
    "area",
    "rules",
  ]);
});

test("required screens explain what is missing; optional ones never block", () => {
  const hint = (id: Parameters<typeof onboardingStepHint>[0], a = {}) =>
    onboardingStepHint(id, { ...empty, ...a }, "personal");
  assert.match(hint("name")!, /2 letters/);
  assert.match(hint("name", { name: "x".repeat(41) })!, /40/);
  assert.equal(hint("name", { name: "  Sree " }), null);
  assert.match(hint("birthday")!, /birthday/);
  assert.match(hint("birthday", { dob: "2015-01-01" })!, /18/);
  assert.match(hint("birthday", { dob: "1990-02-30" })!, /valid/);
  assert.equal(hint("birthday", { dob: adult }), null);
  assert.equal(
    onboardingStepHint("birthday", empty, "personal", 30),
    null,
    "a saved age from an older account is enough",
  );
  assert.match(hint("gender")!, /Choose one/);
  assert.equal(hint("gender", { gender: "other" }), null);
  for (const id of ["photo", "interests", "free", "area", "rules"] as const)
    assert.equal(hint(id), null, id);
});

test("business area, name and category are required", () => {
  const hint = (id: Parameters<typeof onboardingStepHint>[0], a = {}) =>
    onboardingStepHint(id, { ...empty, ...a }, "business");
  assert.match(hint("name")!, /contact/);
  assert.match(hint("businessName", { businessName: "x" })!, /business name/);
  assert.equal(hint("businessName", { businessName: "Sunday Coffee" }), null);
  assert.match(hint("category")!, /kind of place/);
  assert.match(hint("area", { area: "   " })!, /area/);
  assert.equal(hint("area", { area: "Kakkanad" }), null);
});

test("signup resumes at the first unanswered required screen", () => {
  assert.equal(firstIncompleteStep("personal", empty), 0);
  assert.equal(firstIncompleteStep("personal", { ...empty, name: "Sree" }), 1);
  assert.equal(
    firstIncompleteStep("personal", { ...empty, name: "Sree", dob: adult }),
    2,
  );
  assert.equal(
    firstIncompleteStep("personal", {
      ...empty,
      name: "Sree",
      dob: adult,
      gender: "male",
    }),
    7,
  );
  assert.equal(
    firstIncompleteStep("business", {
      ...empty,
      name: "Sree",
      businessName: "Sunday Coffee",
      category: "Café",
    }),
    3,
  );
});
