import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("admin areas render honest counts and escape untrusted area labels", () => {
  const content = { innerHTML: "" };
  const source = readFileSync("admin/app.js", "utf8")
    .replace(/^import .*;\n/, "")
    .split("start().catch")[0];
  const context: any = {
    window: { NEARRY_ADMIN_CONFIG: {} },
    document: { getElementById: () => content },
  };
  runInNewContext(
    source + "\nglobalThis.renderAreas = renderLocations;",
    context,
  );
  context.renderAreas({
    totalUsers: 102,
    locatedUsers: 100,
    unknownUsers: 2,
    areaCount: 1,
    rows: [
      {
        area: "<img src=x onerror=alert(1)>",
        users: 100,
        personal: 90,
        business: 10,
        completed: 80,
        new7: 8,
        new30: 20,
      },
    ],
  });
  assert.match(content.innerHTML, /Account counts, not installs/);
  assert.match(content.innerHTML, /Location not set/);
  assert.match(content.innerHTML, /&lt;img/);
  assert.doesNotMatch(content.innerHTML, /<img/);
  context.renderAreas({ rows: [] });
  assert.match(content.innerHTML, /All caught up/);
});
