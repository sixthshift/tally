// docs/spec.md §7.2: every server function and route that takes a card,
// entry, photo or wallet id refuses someone from another wallet exactly as it
// refuses an id that exists nowhere.
import { expect, test } from "vitest";
import walletRepo from "../../../src/db/models/wallet/repo";
import { handlePhotoDelete, handlePhotoGet, handlePhotoUpload } from "../../../src/server/cards/photos";
import { createCard, deleteCard, moveCard, setArchived, updateCard } from "../../../src/server/fns/cards";
import { postEntries } from "../../../src/server/fns/entries";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { expectSameRefusal, refusalOf } from "../../helpers/refusal";
import { asUser, callServerFn, useTempDataDir } from "../../helpers/server";
import { addCard, household, jpeg, newEntry, photoRequest, post, routeCall, uploadRequest } from "./fixtures";

useTempDataDir();

const random = () => crypto.randomUUID();

test("every card function needs a session", async () => {
  const { ann } = await household();
  const card = await addCard(ann);
  for (const call of [
    () => callServerFn(getSnapshot),
    () => callServerFn(createCard, { merchant: "X", walletId: ann.walletId, balanceCents: 1 } as never),
    () => callServerFn(updateCard, { id: card.id, patch: { merchant: "X" } }),
    () => callServerFn(moveCard, { id: card.id, walletId: ann.walletId }),
    () => callServerFn(setArchived, { id: card.id, archived: true }),
    () => callServerFn(deleteCard, { id: card.id }),
    () => callServerFn(postEntries, { entries: [] }),
  ]) {
    expect(await refusalOf(call)).toEqual({ status: 401, message: "Sign in to continue" });
  }
});

test("someone else's card is refused exactly like a random id, by every card function", async () => {
  const { ann, eve } = await household();
  const card = await addCard(ann);
  const as = asUser(eve.cookie);
  await expectSameRefusal(
    () => as(updateCard, { id: card.id, patch: { merchant: "Mine" } }),
    () => as(updateCard, { id: random(), patch: { merchant: "Mine" } })
  );
  await expectSameRefusal(
    () => as(moveCard, { id: card.id, walletId: eve.walletId }),
    () => as(moveCard, { id: random(), walletId: eve.walletId })
  );
  await expectSameRefusal(
    () => as(setArchived, { id: card.id, archived: true }),
    () => as(setArchived, { id: random(), archived: true })
  );
  await expectSameRefusal(
    () => as(deleteCard, { id: card.id }),
    () => as(deleteCard, { id: random() })
  );
  // Nothing changed.
  const [still] = (await asUser(ann.cookie)(getSnapshot)).cards;
  expect(still).toMatchObject({ id: card.id, merchant: "Coffee Co", walletId: ann.walletId, archivedAt: null });
});

test("a card can't be created in, or moved into, a wallet you're not in", async () => {
  const { ann, eve } = await household();
  const evesCard = await addCard(eve);
  const as = asUser(eve.cookie);
  await expectSameRefusal(
    () => as(createCard, { merchant: "Sneaky", walletId: ann.walletId, balanceCents: 100 } as never),
    () => as(createCard, { merchant: "Sneaky", walletId: random(), balanceCents: 100 } as never)
  );
  await expectSameRefusal(
    () => as(moveCard, { id: evesCard.id, walletId: ann.walletId }),
    () => as(moveCard, { id: evesCard.id, walletId: random() })
  );
  expect((await asUser(ann.cookie)(getSnapshot)).cards).toEqual([]);
});

test("a deleted wallet's cards, and a deleted card, are refused like random ids", async () => {
  const { ann } = await household();
  const card = await addCard(ann);
  const other = await addCard(ann);
  const as = asUser(ann.cookie);
  await as(deleteCard, { id: card.id });
  await expectSameRefusal(
    () => as(updateCard, { id: card.id, patch: { merchant: "Back" } }),
    () => as(updateCard, { id: random(), patch: { merchant: "Back" } })
  );
  walletRepo.softDelete(ann.walletId);
  await expectSameRefusal(
    () => as(setArchived, { id: other.id, archived: true }),
    () => as(setArchived, { id: random(), archived: true })
  );
});

test("a removed member loses the wallet's cards at once", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  walletRepo.removeMember(ann.walletId, bob.id);
  await expectSameRefusal(
    () => asUser(bob.cookie)(updateCard, { id: card.id, patch: { merchant: "Bob's" } }),
    () => asUser(bob.cookie)(updateCard, { id: random(), patch: { merchant: "Bob's" } })
  );
  expect((await asUser(bob.cookie)(getSnapshot)).cards).toEqual([]);
});

test("entries on someone else's card, or voiding their entry, are rejected exactly like random ids", async () => {
  const { ann, eve } = await household();
  const annsCard = await addCard(ann);
  const evesCard = await addCard(eve);
  const annsSpend = newEntry(annsCard.id);
  expect((await post(ann.cookie, [annsSpend])).accepted).toEqual([annsSpend.id]);

  // On Ann's card: not_found, the same as on a card that does not exist.
  const theirs = newEntry(annsCard.id);
  const nobodys = newEntry(random());
  expect(await post(eve.cookie, [theirs, nobodys])).toEqual({
    accepted: [],
    rejected: [
      { id: theirs.id, reason: "not_found" },
      { id: nobodys.id, reason: "not_found" },
    ],
  });

  // A void of Ann's entry, on Ann's card or smuggled onto Eve's own card.
  const voidOnHers = newEntry(annsCard.id, { kind: "void", amountCents: 0, refEntryId: annsSpend.id });
  const voidOnMine = newEntry(evesCard.id, { kind: "void", amountCents: 0, refEntryId: annsSpend.id });
  const voidOfNothing = newEntry(evesCard.id, { kind: "void", amountCents: 0, refEntryId: random() });
  expect(await post(eve.cookie, [voidOnHers, voidOnMine, voidOfNothing])).toEqual({
    accepted: [],
    rejected: [
      { id: voidOnHers.id, reason: "not_found" },
      { id: voidOnMine.id, reason: "void_target_not_found" },
      { id: voidOfNothing.id, reason: "void_target_not_found" },
    ],
  });

  // Reusing the id of Ann's entry, on Eve's own card, is refused too: nothing is overwritten.
  expect(await post(eve.cookie, [{ ...newEntry(evesCard.id), id: annsSpend.id }])).toEqual({
    accepted: [],
    rejected: [{ id: annsSpend.id, reason: "not_found" }],
  });
  const snapshot = await asUser(ann.cookie)(getSnapshot);
  expect(snapshot.entries.find((e) => e.id === annsSpend.id)).toMatchObject({ cardId: annsCard.id, kind: "spend", createdBy: ann.id });
  expect(snapshot.entries.filter((e) => e.kind === "void")).toEqual([]);
});

test("photo routes refuse someone else's card or photo exactly like random ids, and need a session", async () => {
  const { ann, eve } = await household();
  const card = await addCard(ann);
  const uploaded = await handlePhotoUpload(uploadRequest(ann.cookie, card.id, "front", jpeg()), card.id);
  expect(uploaded.status).toBe(201);
  const photoId = ((await uploaded.json()) as { photos: { id: string }[] }).photos[0]!.id;

  await expectSameRefusal(
    () => routeCall(handlePhotoUpload(uploadRequest(eve.cookie, card.id, "front", jpeg()), card.id)),
    () => {
      const id = random();
      return routeCall(handlePhotoUpload(uploadRequest(eve.cookie, id, "front", jpeg()), id));
    }
  );
  await expectSameRefusal(
    () => routeCall(handlePhotoGet(photoRequest(eve.cookie, photoId), photoId)),
    () => {
      const id = random();
      return routeCall(handlePhotoGet(photoRequest(eve.cookie, id), id));
    }
  );
  await expectSameRefusal(
    () => routeCall(handlePhotoDelete(photoRequest(eve.cookie, photoId, "DELETE"), photoId)),
    () => {
      const id = random();
      return routeCall(handlePhotoDelete(photoRequest(eve.cookie, id, "DELETE"), id));
    }
  );

  for (const response of [
    handlePhotoUpload(uploadRequest(null, card.id, "front", jpeg()), card.id),
    handlePhotoGet(photoRequest(null, photoId), photoId),
    handlePhotoDelete(photoRequest(null, photoId, "DELETE"), photoId),
  ]) {
    expect((await response).status).toBe(401);
  }

  // Ann's photo is still there and still hers.
  expect((await handlePhotoGet(photoRequest(ann.cookie, photoId), photoId)).status).toBe(200);

  // A deleted card's photos go with it.
  await asUser(ann.cookie)(deleteCard, { id: card.id });
  expect((await handlePhotoGet(photoRequest(ann.cookie, photoId), photoId)).status).toBe(404);
});
