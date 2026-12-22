// PIN reveal end to end (docs/spec.md §7.3) over the real ports: a card made
// with createCard, a passkey on the software authenticator, the PIN decrypted
// from the database, audit rows in the `audit` table and in the card's
// history, and 10 reveals per user per 10 minutes counted from that table.
import { expect, test } from "vitest";
import inviteRepo from "../../../src/db/models/invite/repo";
import walletRepo from "../../../src/db/models/wallet/repo";
import { hashToken, newToken } from "../../../src/server/auth/tokens";
import { getDb } from "../../../src/server/core/db";
import { beginReveal, REVEAL_LIMIT, revealPin } from "../../../src/server/fns/reveal";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { person } from "../../helpers/people";
import { expectSameRefusal, refusalOf } from "../../helpers/refusal";
import { asUser, useTempDataDir } from "../../helpers/server";
import { CookieJar, registerThroughLink, SoftAuthenticator } from "../../helpers/webauthn";
import { addCard, PIN } from "./fixtures";

useTempDataDir();

async function withPasskey(name: string) {
  const someone = await person(name);
  const token = newToken();
  inviteRepo.create({ kind: "device", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000), userId: someone.id, createdBy: someone.id });
  const authenticator = new SoftAuthenticator();
  const result = await registerThroughLink(new CookieJar(), authenticator, token);
  if (result.status !== 200) throw new Error(`registration failed: ${JSON.stringify(result.body)}`);
  return { ...someone, authenticator };
}

async function reveal(who: { cookie: string; authenticator: SoftAuthenticator }, cardId: string) {
  const as = asUser(who.cookie);
  const options = await as(beginReveal, { cardId });
  return as(revealPin, { cardId, assertion: who.authenticator.assert(options) as never });
}

const auditRows = () => getDb().query("SELECT user_id, action, card_id FROM audit ORDER BY at, rowid").all();

test("a member reveals the PIN; the audit row lands in the table and the card's history", async () => {
  const ann = await withPasskey("Ann");
  const bob = await withPasskey("Bob");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  const card = await addCard(ann);
  expect(await reveal(bob, card.id)).toEqual({ pin: PIN });
  expect(auditRows()).toEqual([{ user_id: bob.id, action: "reveal_pin", card_id: card.id }]);
  const { audits } = await asUser(ann.cookie)(getSnapshot);
  expect(audits).toEqual([{ id: expect.any(String), cardId: card.id, userId: bob.id, userName: "Bob", action: "reveal_pin", at: expect.any(String) }]);
});

test("someone else's card, a card with no PIN and no card at all are the same refusal, and leave no audit", async () => {
  const ann = await withPasskey("Ann");
  const eve = await withPasskey("Eve");
  const annsCard = await addCard(ann);
  const evesPinless = await addCard(eve, { pin: null });
  await expectSameRefusal(
    () => reveal(eve, annsCard.id),
    () => reveal(eve, crypto.randomUUID())
  );
  await expectSameRefusal(
    () => reveal(eve, evesPinless.id),
    () => reveal(eve, crypto.randomUUID())
  );
  expect(auditRows()).toEqual([]);
});

test("the 11th reveal in 10 minutes is 429, and the refusal is in the card's history", async () => {
  const ann = await withPasskey("Ann");
  const card = await addCard(ann);
  const other = await addCard(ann);
  // The limit is per user, across cards.
  for (let i = 0; i < REVEAL_LIMIT.max; i++) expect(await reveal(ann, i % 2 ? card.id : other.id)).toEqual({ pin: PIN });
  expect(await refusalOf(() => reveal(ann, card.id))).toMatchObject({ status: 429 });
  const { audits } = await asUser(ann.cookie)(getSnapshot);
  expect(audits.filter((a) => a.action === "reveal_pin")).toHaveLength(10);
  expect(audits.at(-1)).toMatchObject({ action: "reveal_pin_refused", cardId: card.id, userId: ann.id });
});

test("reveals older than the window no longer count", async () => {
  const ann = await withPasskey("Ann");
  const card = await addCard(ann);
  const old = new Date(Date.now() - REVEAL_LIMIT.windowMs - 1000).toISOString();
  const insert = getDb().prepare("INSERT INTO audit (id, user_id, action, card_id, at) VALUES (?, ?, 'reveal_pin', ?, ?)");
  for (let i = 0; i < REVEAL_LIMIT.max; i++) insert.run(crypto.randomUUID(), ann.id, card.id, old);
  expect(await reveal(ann, card.id)).toEqual({ pin: PIN });
});
