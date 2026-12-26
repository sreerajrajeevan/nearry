import test from "node:test";
import assert from "node:assert/strict";
import { openAppNotification } from "../src/services/openNotification";
import { appAlerts } from "../src/services/appAlert";
import type { AppNotification } from "../src/services/mappers";

const notice: AppNotification = {
  id: "notice-1",
  kind: "request_declined",
  title: "Request declined",
  body: '"Football tonight" didn’t work out this time\nReason: We already have enough goalkeepers.',
  refId: "plan-1",
  read: false,
  createdAt: "2026-12-26T08:00:00Z",
};

test("opening a rejection displays its full saved message before offering the plan", () => {
  const routes: unknown[] = [];
  openAppNotification(notice, "personal", (...args) => routes.push(args));
  const popup = appAlerts.getSnapshot()!;
  assert.equal(popup.title, "Request declined");
  assert.equal(popup.message, notice.body);
  assert.equal(routes.length, 0);
  appAlerts.choose(popup.id, 1);
  assert.deepEqual(routes, [["PostDetails", { postId: "plan-1" }]]);
  appAlerts.choose(popup.id, 1);
  assert.equal(routes.length, 1);
});

test("a rejection can be closed without navigating, including when already read", () => {
  let navigations = 0;
  openAppNotification(
    { ...notice, read: true },
    "personal",
    () => navigations++,
  );
  const popup = appAlerts.getSnapshot()!;
  appAlerts.choose(popup.id, 0);
  assert.equal(navigations, 0);
  assert.equal(appAlerts.getSnapshot(), null);
});

test("a rejection without a linked plan still shows its reason", () => {
  openAppNotification({ ...notice, refId: undefined }, "personal", () => {
    assert.fail("No plan is linked");
  });
  const popup = appAlerts.getSnapshot()!;
  assert.equal(popup.message, notice.body);
  assert.equal(popup.buttons.length, 1);
  appAlerts.choose(popup.id, 0);
});

test("older rejections without a body use a readable explanation", () => {
  openAppNotification({ ...notice, body: " " }, "personal", () => {});
  const popup = appAlerts.getSnapshot()!;
  assert.match(popup.message!, /without adding a reason/);
  appAlerts.choose(popup.id, 0);
});

test("approval and chat notifications keep their direct destinations", () => {
  const routes: unknown[] = [];
  const navigate = (...args: unknown[]) => routes.push(args);
  openAppNotification(
    { ...notice, kind: "request_approved" },
    "personal",
    navigate,
  );
  openAppNotification(
    { ...notice, kind: "message", refId: "chat-1" },
    "personal",
    navigate,
  );
  assert.deepEqual(routes, [
    ["PostDetails", { postId: "plan-1" }],
    ["Conversation", { conversationId: "chat-1" }],
  ]);
  assert.equal(appAlerts.getSnapshot(), null);
});
