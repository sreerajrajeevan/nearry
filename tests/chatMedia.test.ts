import test from "node:test";
import assert from "node:assert/strict";
import {
  chatMediaPath,
  fitWithin,
  formatVoiceDuration,
  mediaFromRow,
} from "../src/utils/chatMedia";
import { ChatOutbox } from "../src/utils/chatOutbox";

const chat = "11111111-2222-3333-4444-555555555555";
const me = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

test("media paths sit in the chat's folder under the sender", () => {
  assert.equal(
    chatMediaPath("dm", chat, me, "key-12345678", "voice"),
    `dm/${chat}/${me}/key-12345678.m4a`,
  );
  assert.equal(
    chatMediaPath("group", chat, me, "key-12345678", "image"),
    `group/${chat}/${me}/key-12345678.jpg`,
  );
  assert.throws(() => chatMediaPath("dm", "../x", me, "key-12345678", "voice"));
  assert.throws(() => chatMediaPath("dm", chat, me, "bad/key", "voice"));
});

test("voice lengths read like a clock", () => {
  assert.equal(formatVoiceDuration(0), "0:00");
  assert.equal(formatVoiceDuration(7_400), "0:07");
  assert.equal(formatVoiceDuration(83_000), "1:23");
  assert.equal(formatVoiceDuration(120_000), "2:00");
});

test("photos shrink to fit 1600 px and keep their shape", () => {
  assert.equal(fitWithin(1200, 900), null);
  assert.deepEqual(fitWithin(4000, 3000), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(1080, 2400), { width: 720, height: 1600 });
});

test("server rows carry media only when complete", () => {
  assert.deepEqual(
    mediaFromRow({
      media_kind: "voice",
      media_path: "dm/x/y/z.m4a",
      media_duration_ms: 4000,
    }),
    { kind: "voice", path: "dm/x/y/z.m4a", durationMs: 4000 },
  );
  assert.equal(mediaFromRow({ media_kind: null, media_path: null }), undefined);
  assert.equal(
    mediaFromRow({ media_kind: "voice", media_path: "" }),
    undefined,
  );
});

test("a voice note shows straight away and retries with the same file", async () => {
  const box = new ChatOutbox(() => {});
  assert.equal(
    box.add("voice-1", "", {
      kind: "voice",
      uri: "file:///v.m4a",
      durationMs: 5000,
    }),
    true,
  );
  const item = box.snapshot()[0];
  assert.equal(item.body, "🎤 Voice message");
  assert.deepEqual(item.media, {
    kind: "voice",
    path: "file:///v.m4a",
    durationMs: 5000,
    local: true,
  });
  const seen: unknown[] = [];
  await box.send("voice-1", async (_body, key, media) => {
    seen.push([key, media?.uri]);
    throw new Error("offline");
  });
  assert.equal(box.snapshot()[0].delivery, "failed");
  await box.send("voice-1", async (_body, key, media) => {
    seen.push([key, media?.uri]);
  });
  assert.deepEqual(seen, [
    ["voice-1", "file:///v.m4a"],
    ["voice-1", "file:///v.m4a"],
  ]);
  assert.deepEqual(box.snapshot(), []);
});
