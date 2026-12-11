import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INTRO_SCENES, popDelay } from "../src/utils/introScenes";

const glyphs = JSON.parse(
  readFileSync(
    "node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Feather.json",
    "utf8",
  ),
);

test("each account type has three scenes of 3 to 5 badges", () => {
  for (const role of ["personal", "business"] as const) {
    assert.equal(INTRO_SCENES[role].length, 3);
    for (const scene of INTRO_SCENES[role])
      assert.ok(scene.length >= 3 && scene.length <= 5);
  }
});

test("every badge sits inside the card and uses a real Feather icon", () => {
  for (const scenes of Object.values(INTRO_SCENES))
    for (const scene of scenes)
      for (const badge of scene) {
        assert.ok(badge.x >= 15 && badge.x <= 85, `x ${badge.x}`);
        assert.ok(badge.y >= 15 && badge.y <= 85, `y ${badge.y}`);
        if (badge.kind !== "avatar")
          assert.ok(
            badge.icon in glyphs,
            `${badge.icon} is not a Feather icon`,
          );
      }
});

test("badges pop in one after another", () => {
  assert.deepEqual([0, 1, 2, 3].map(popDelay), [0, 150, 300, 450]);
});
