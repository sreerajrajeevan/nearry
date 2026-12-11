import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PRIVATE_SCREENS, replayStep } from "../src/utils/sessionReplayPolicy";

test("entering a private screen pauses recording without naming it", () => {
  assert.deepEqual(replayStep("Conversation", false), {
    screen: null,
    pause: true,
  });
  assert.deepEqual(replayStep("PersonalAuth", false), {
    screen: null,
    pause: true,
  });
});

test("moving between private screens leaves recording paused", () => {
  assert.deepEqual(replayStep("PlanGroup", true), {
    screen: null,
    pause: null,
  });
});

test("leaving a private screen names the new screen and resumes", () => {
  assert.deepEqual(replayStep("Nearby", true), {
    screen: "Nearby",
    pause: false,
  });
});

test("public screens are named and recording stays on", () => {
  assert.deepEqual(replayStep("PersonalOnboarding", false), {
    screen: "PersonalOnboarding",
    pause: null,
  });
});

test("an unknown current route changes nothing", () => {
  assert.deepEqual(replayStep(undefined, false), { screen: null, pause: null });
  assert.deepEqual(replayStep(undefined, true), { screen: null, pause: null });
});

test("every private screen name is a real route", () => {
  const dir = "src/navigation";
  const routes = new Set<string>();
  for (const file of readdirSync(dir))
    for (const m of readFileSync(`${dir}/${file}`, "utf8").matchAll(
      /name="([A-Za-z]+)"/g,
    ))
      routes.add(m[1]);
  for (const name of PRIVATE_SCREENS)
    assert.ok(routes.has(name), `${name} is not a navigator route`);
});
