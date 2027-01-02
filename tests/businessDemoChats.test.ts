import test from "node:test";
import assert from "node:assert/strict";
import {
  businessDemoConversations,
  mockBookings,
  mockConversations,
} from "../src/data/mock";
import { chatIdentity } from "../src/utils/chatIdentity";

test("the business demo lists its booking chats under the customer's name", () => {
  const chats = businessDemoConversations(mockConversations, mockBookings);
  assert.ok(chats.length >= 1);
  for (const c of chats) {
    assert.ok(c.bookingId);
    const who = chatIdentity({
      name: c.otherName,
      isBusiness: c.otherIsBusiness,
      businessName: c.otherBusinessName,
      booking: true,
      contextTitle: c.contextTitle,
    });
    assert.notEqual(who.title, "Studio Nine");
    assert.equal(who.kind, "customer");
  }
});

test("plan chats of the personal demo do not appear for the business", () => {
  const chats = businessDemoConversations(mockConversations, mockBookings);
  assert.ok(chats.every((c) => !c.postId));
});

test("the shared sample chats are left unchanged", () => {
  const before = JSON.stringify(mockConversations);
  businessDemoConversations(mockConversations, mockBookings);
  assert.equal(JSON.stringify(mockConversations), before);
});
