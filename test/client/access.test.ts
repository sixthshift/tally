import { expect, test } from "vitest";
import { OFFLINE_REASON, SIGNED_OUT_REASON, writeAccess } from "../../src/client/access";
import { balanceAfter } from "../../src/routes/cards/card/components/useEntrySheet";

test("online and signed in: everything", () => {
  expect(writeAccess({ online: true, hasCopy: true })).toMatchObject({ canLog: true, canChange: true, signedOut: false });
});

test("offline: spends still log; online-only things say why they're off", () => {
  expect(writeAccess({ online: false, hasCopy: true })).toMatchObject({ canLog: true, canChange: false, changeReason: OFFLINE_REASON });
});

test("signed out: read-only, both ways", () => {
  expect(writeAccess({ online: true, hasCopy: true, error: "signed-out" })).toMatchObject({
    canLog: false,
    logReason: SIGNED_OUT_REASON,
    canChange: false,
    changeReason: SIGNED_OUT_REASON,
  });
});

test("no copy yet: nothing to log against", () => {
  expect(writeAccess({ online: true, hasCopy: false }).canLog).toBe(false);
});

test("the toast's balance after an entry", () => {
  expect(balanceAfter("spend", 5000, 1240)).toBe(3760);
  expect(balanceAfter("topup", 5000, 1000)).toBe(6000);
  expect(balanceAfter("check", 5000, 4200)).toBe(4200);
  expect(balanceAfter("spend", 500, 1000)).toBe(-500);
});
