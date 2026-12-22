// PIN reveal (docs/spec.md §7.3) with the cards ports faked: a fresh passkey
// assertion from the user's own passkey, the same 404 for not-yours and
// no-such-card, an audit row per reveal, and 10 reveals per 10 minutes.
import { afterEach, beforeEach, expect, test } from "vitest";
import inviteRepo from "../../src/db/models/invite/repo";
import { hashToken, newToken } from "../../src/server/auth/tokens";
import { beginReveal, REVEAL_LIMIT, revealPin } from "../../src/server/fns/reveal";
import { type RevealAudit, setRevealPorts } from "../../src/server/reveal/ports";
import { person } from "../helpers/people";
import { expectSameRefusal, refusalOf } from "../helpers/refusal";
import { asUser, callServerFn, useTempDataDir } from "../helpers/server";
import { CookieJar, registerThroughLink, SoftAuthenticator } from "../helpers/webauthn";

useTempDataDir();

const annsCard = crypto.randomUUID();
let audits: RevealAudit[];
let restore: () => void;
let annId: string;

beforeEach(() => {
  audits = [];
  // Ann's card has PIN 4321; nobody else's cards exist for her.
  restore = setRevealPorts({
    pinOf: async (userId, cardId) => (userId === annId && cardId === annsCard ? "4321" : null),
    audit: async (row) => {
      audits.push(row);
    },
    revealsSince: async (userId, since) => audits.filter((a) => a.userId === userId && a.action === "reveal_pin" && a.at >= since).length,
  });
});

afterEach(() => restore());

/** A person with a real passkey on a software authenticator. */
async function withPasskey(name: string) {
  const someone = await person(name);
  const token = newToken();
  inviteRepo.create({ kind: "device", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000), userId: someone.id, createdBy: someone.id });
  const authenticator = new SoftAuthenticator();
  const result = await registerThroughLink(new CookieJar(), authenticator, token);
  if (result.status !== 200) throw new Error(`registration failed: ${JSON.stringify(result.body)}`);
  return { ...someone, authenticator };
}

async function reveal(who: { cookie: string; authenticator: SoftAuthenticator }, cardId: string, overrides: { origin?: string } = {}) {
  const as = asUser(who.cookie);
  const options = await as(beginReveal, { cardId });
  return as(revealPin, { cardId, assertion: who.authenticator.assert(options, overrides) as never });
}

test("a fresh assertion reveals the PIN and writes an audit row", async () => {
  const ann = await withPasskey("Ann");
  annId = ann.id;
  expect(await reveal(ann, annsCard)).toEqual({ pin: "4321" });
  expect(audits).toEqual([{ userId: ann.id, cardId: annsCard, action: "reveal_pin", at: expect.any(String) }]);
});

test("beginReveal asks for user verification from the user's own passkeys only", async () => {
  const ann = await withPasskey("Ann");
  const options = await asUser(ann.cookie)(beginReveal, { cardId: annsCard });
  expect(options.userVerification).toBe("required");
  expect(options.allowCredentials?.map((c) => c.id)).toEqual(ann.authenticator.credentials.map((c) => c.id.toString("base64url")));
});

test("someone else's card is refused exactly like a card that does not exist", async () => {
  const ann = await withPasskey("Ann");
  annId = ann.id;
  const eve = await withPasskey("Eve");
  await expectSameRefusal(
    () => reveal(eve, annsCard),
    () => reveal(eve, crypto.randomUUID())
  );
  expect(audits).toEqual([]);
});

test("another person's passkey, a reused challenge, a wrong origin or no challenge fails the check", async () => {
  const ann = await withPasskey("Ann");
  annId = ann.id;
  const eve = await withPasskey("Eve");
  const as = asUser(ann.cookie);

  // Eve's authenticator signs Ann's challenge: not one of Ann's passkeys.
  const options = await as(beginReveal, { cardId: annsCard });
  const forged = eve.authenticator.assert({ challenge: options.challenge });
  expect((await refusalOf(() => as(revealPin, { cardId: annsCard, assertion: forged as never }))).status).toBe(403);

  // A good assertion, replayed.
  const fresh = await as(beginReveal, { cardId: annsCard });
  const assertion = ann.authenticator.assert(fresh);
  expect(await as(revealPin, { cardId: annsCard, assertion: assertion as never })).toEqual({ pin: "4321" });
  expect((await refusalOf(() => as(revealPin, { cardId: annsCard, assertion: assertion as never }))).status).toBe(403);

  // A challenge for one card does not open another.
  const other = await as(beginReveal, { cardId: crypto.randomUUID() });
  expect((await refusalOf(() => as(revealPin, { cardId: annsCard, assertion: ann.authenticator.assert(other) as never }))).status).toBe(403);

  expect((await refusalOf(() => reveal(ann, annsCard, { origin: "https://evil.example" }))).status).toBe(403);
});

test("10 reveals per 10 minutes; the 11th is 429 and leaves a refusal in the history", async () => {
  const ann = await withPasskey("Ann");
  annId = ann.id;
  for (let i = 0; i < REVEAL_LIMIT.max; i++) expect(await reveal(ann, annsCard)).toEqual({ pin: "4321" });
  expect(await refusalOf(() => reveal(ann, annsCard))).toMatchObject({ status: 429 });
  expect(audits.filter((a) => a.action === "reveal_pin")).toHaveLength(10);
  expect(audits.at(-1)).toMatchObject({ action: "reveal_pin_refused", cardId: annsCard, userId: ann.id });
});

test("reveals older than 10 minutes no longer count", async () => {
  const ann = await withPasskey("Ann");
  annId = ann.id;
  const old = new Date(Date.now() - REVEAL_LIMIT.windowMs - 1000).toISOString();
  for (let i = 0; i < REVEAL_LIMIT.max; i++) audits.push({ userId: ann.id, cardId: annsCard, action: "reveal_pin", at: old });
  expect(await reveal(ann, annsCard)).toEqual({ pin: "4321" });
});

test("reveal needs a session", async () => {
  expect((await refusalOf(() => callServerFn(beginReveal, { cardId: annsCard }))).status).toBe(401);
});
