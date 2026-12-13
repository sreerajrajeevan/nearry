import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function load(role: string) {
  const content = { innerHTML: "" };
  const source = readFileSync("admin/app.js", "utf8")
    .replace(/^import .*;\n/, "")
    .split("start().catch")[0];
  const context: any = {
    window: { NEARRY_ADMIN_CONFIG: {} },
    document: { getElementById: () => content },
  };
  runInNewContext(
    source +
      `\nrole = ${JSON.stringify(role)};\nglobalThis.renderAdsForTest = renderAds;`,
    context,
  );
  return { content, render: context.renderAdsForTest };
}

test("admin ads section shows each platform's switch and escapes stored values", () => {
  const { content, render } = load("owner");
  render([
    {
      platform: "android",
      enabled: false,
      unitId: '"><img src=x onerror=alert(1)>',
      everyN: 7,
      updatedAt: "2026-12-14T00:00:00Z",
    },
    {
      platform: "ios",
      enabled: true,
      unitId: "ca-app-pub-3940256099942544/2247696110",
      everyN: 7,
      updatedAt: "2026-12-14T00:00:00Z",
    },
  ]);
  assert.match(content.innerHTML, /Turn ads on/);
  assert.match(content.innerHTML, /Turn ads off/);
  assert.match(content.innerHTML, /Business accounts never see ads/);
  assert.match(
    content.innerHTML,
    /data-ads-toggle="android" data-ads-next="on"/,
  );
  assert.match(content.innerHTML, /data-ads-toggle="ios" data-ads-next="off"/);
  assert.doesNotMatch(content.innerHTML, /<img/);
  assert.doesNotMatch(content.innerHTML, / disabled/);
});

test("moderators can see the ads switch but not use it", () => {
  const { content, render } = load("moderator");
  render([
    {
      platform: "android",
      enabled: false,
      unitId: "",
      everyN: 7,
      updatedAt: null,
    },
  ]);
  assert.match(content.innerHTML, /Only owners can change ads/);
  assert.match(content.innerHTML, /data-ads-toggle="android"[^>]* disabled/);
});
