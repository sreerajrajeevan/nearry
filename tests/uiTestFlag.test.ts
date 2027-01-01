import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("only the walkthrough build turns on the iPhone demo buttons", () => {
  const dir = ".github/workflows";
  const using = readdirSync(dir).filter((file) =>
    readFileSync(`${dir}/${file}`, "utf8").includes("EXPO_PUBLIC_UI_TEST"),
  );
  assert.deepEqual(using, ["ios-walkthrough.yml"]);
  assert.doesNotMatch(readFileSync("eas.json", "utf8"), /EXPO_PUBLIC_UI_TEST/);
});
