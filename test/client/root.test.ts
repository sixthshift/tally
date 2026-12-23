// The root's data rules: which pages a signed-out visitor may open (docs/spec.md
// §10), and what the toast says when the server refuses an entry (§6).
import { expect, test } from "vitest";
import { isSignedOutPath, leftBehindNotice, rejectionMessage, savedToDeletedMessage } from "../../src/routes/root";
import { card, check } from "./fakes";

test("setup, invite, link and sign-in stay reachable signed out; nothing else does", () => {
  for (const path of ["/signin", "/setup", "/invite/abc", "/link/abc"]) expect(isSignedOutPath(path), path).toBe(true);
  for (const path of ["/", "/settings", "/cards/abc", "/activity", "/signinx", "/linked"]) expect(isSignedOutPath(path), path).toBe(false);
});

test("a refused entry's toast names the card and what was lost", () => {
  const myer = card("Myer");
  const entry = { ...check(myer.id, 0), kind: "spend" as const, amountCents: 1240 };
  expect(rejectionMessage({ entry, reason: "not_found", card: myer })).toBe("Your spend on Myer couldn't be saved");
  expect(rejectionMessage({ entry: { ...entry, kind: "void" }, reason: "void_of_void" })).toBe("Your undo on a card that's gone couldn't be saved");
});

test("an entry stored on a deleted card says it was saved, in its own word", () => {
  const myer = card("Myer");
  const says = (kind: "spend" | "topup" | "check" | "void") => savedToDeletedMessage({ entry: { ...check(myer.id, 0), kind }, card: myer });
  expect(says("spend")).toBe("Your spend on Myer was saved, but the card has been deleted");
  expect(says("topup")).toBe("Your top up on Myer was saved, but the card has been deleted");
  expect(says("check")).toBe("Your balance check on Myer was saved, but the card has been deleted");
  expect(says("void")).toBe("Your undo on Myer was saved, but the card has been deleted");
});

test("when the phone changes hands, the notice says whose entries wait and what they need", () => {
  expect(leftBehindNotice({ name: "Ann", count: 1, saved: true })).toEqual({
    title: "1 change Ann logged here hasn't been sent",
    body: "It'll be sent when Ann next signs in on this device.",
  });
  expect(leftBehindNotice({ name: "Ann", count: 2, saved: false })).toEqual({
    title: "2 changes Ann logged here aren't all saved",
    body: "Keep Tally open until Ann signs in on this device again. Closing it loses any that aren't saved.",
  });
});
