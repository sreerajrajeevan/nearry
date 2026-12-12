import test from "node:test";
import assert from "node:assert/strict";
import {
  checkInHeadline,
  parsePassCode,
  passQrValue,
} from "../src/utils/bookingPass";

test("scanned QR text, typed codes and stray spaces become one pass code", () => {
  assert.equal(parsePassCode(passQrValue("NR-7K4Q2M")), "NR-7K4Q2M");
  assert.equal(parsePassCode("nr-7k4q2m"), "NR-7K4Q2M");
  assert.equal(parsePassCode(" 7K4 Q2M "), "NR-7K4Q2M");
  assert.equal(parsePassCode("NEARRYPASS:NR-7K4Q2M"), "NR-7K4Q2M");
});

test("other QR codes and short input are ignored", () => {
  for (const junk of [
    "https://example.com",
    "",
    "NR-123",
    "upi://pay?pa=x",
    "NR-7K4Q2M9",
  ])
    assert.equal(parsePassCode(junk), null, junk);
});

test("every check-in result has a headline", () => {
  assert.deepEqual(checkInHeadline({ result: "checked_in" }), {
    title: "Checked in",
    tone: "good",
  });
  assert.equal(checkInHeadline({ result: "already" }).tone, "warn");
  assert.equal(checkInHeadline({ result: "other_business" }).tone, "bad");
  assert.equal(
    checkInHeadline({ result: "not_found" }).title,
    "Pass not found",
  );
});
