import test from "node:test";
import assert from "node:assert/strict";
import {
  SAVED_PROFILE_MAX_AGE_MS,
  isConnectionFailure,
  usableSavedProfile,
} from "../src/utils/savedProfile";
import type { Profile } from "../src/services/mappers";

const now = Date.UTC(2027, 0, 2, 6);
const profile = {
  id: "me",
  accountType: "personal",
  displayName: "Sree",
  interests: [],
  businessDetails: {},
  verificationStatus: "none",
  onboardingCompleted: true,
  roleSelected: true,
  createdAt: "2026-10-11T00:00:00Z",
} as unknown as Profile;
const saved = (p: Partial<Profile> = {}, at = now - 60_000) => ({
  version: 1,
  savedAt: at,
  profile: { ...profile, ...p },
});
const ready = () => true;

test("opens with the saved profile of the same, fully set-up account", () => {
  assert.equal(
    usableSavedProfile(saved(), "me", ready, now)?.displayName,
    "Sree",
  );
});

test("never for another account", () => {
  assert.equal(usableSavedProfile(saved(), "someone-else", ready, now), null);
});

test("waits for the server when the account was not in good standing or set up", () => {
  assert.equal(
    usableSavedProfile(saved({ suspendedAt: "x" }), "me", ready, now),
    null,
  );
  assert.equal(
    usableSavedProfile(saved({ deletionRequestedAt: "x" }), "me", ready, now),
    null,
  );
  assert.equal(
    usableSavedProfile(saved({ roleSelected: false }), "me", ready, now),
    null,
  );
  assert.equal(
    usableSavedProfile(saved(), "me", () => false, now),
    null,
  );
});

test("ignores old, future-dated or damaged saves", () => {
  assert.equal(
    usableSavedProfile(
      saved({}, now - SAVED_PROFILE_MAX_AGE_MS - 1),
      "me",
      ready,
      now,
    ),
    null,
  );
  assert.equal(
    usableSavedProfile(saved({}, now + 3_600_000), "me", ready, now),
    null,
  );
  assert.equal(
    usableSavedProfile({ version: 2, savedAt: now, profile }, "me", ready, now),
    null,
  );
  assert.equal(usableSavedProfile("junk", "me", ready, now), null);
  assert.equal(usableSavedProfile(null, "me", ready, now), null);
});

test("tells a bad connection from an answer from the server", () => {
  assert.equal(
    isConnectionFailure(new TypeError("Network request failed")),
    true,
  );
  assert.equal(
    isConnectionFailure(
      new Error(
        "The request took too long. Check your connection and try again.",
      ),
    ),
    true,
  );
  assert.equal(isConnectionFailure({ message: "Failed to fetch" }), true);
  assert.equal(
    isConnectionFailure(
      new Error(
        "Your profile is missing. Ask the administrator to restore it, then retry.",
      ),
    ),
    false,
  );
  assert.equal(isConnectionFailure({ message: "Account unavailable" }), false);
  assert.equal(isConnectionFailure({ message: "JWT expired" }), false);
});
