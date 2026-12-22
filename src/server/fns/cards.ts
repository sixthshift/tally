// Adding, editing, moving, archiving, deleting and restoring cards
// (docs/spec.md §3.2, §3.4, §8). Online-only. Every one finds its card through
// `requireCard` (or `restorableState`, to restore), so someone else's card and no
// card at all are the same 404.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import audits from "../../db/models/audit/repo";
import cards, { type CardFields } from "../../db/models/card/repo";
import entries from "../../db/models/entry/repo";
import { type CardPatch, type CardView, cardInputSchema, cardName, cardPatchSchema, type DeletedCardView, numberLast4 } from "../../domain/card";
import { balanceOf } from "../../domain/ledger";
import { requireUser } from "../auth/session";
import { requireMember } from "../authz";
import { requireCard, restorableCards, restorableState } from "../cards/access";
import { cardView } from "../cards/view";
import { getDb } from "../core/db";
import { NotFoundError } from "../core/errors";
import { encryptString } from "../crypto";

const Id = z.uuid();

/** Ciphertext for a number or PIN; null stays null. */
async function seal(value: string | null): Promise<string | null> {
  return value === null ? null : encryptString(value);
}

/** The columns an edit changes. A field left out stays as it is; null clears it. A date and "no expiry" each clear the other. */
async function columnsOf(patch: CardPatch): Promise<CardFields> {
  const { number, pin, ...plain } = patch;
  const fields: CardFields = {};
  for (const [key, value] of Object.entries(plain)) if (value !== undefined) Object.assign(fields, { [key]: value });
  if (patch.expiresOn) fields.noExpiry = false;
  if (patch.noExpiry) fields.expiresOn = null;
  if (number !== undefined) {
    fields.numberEnc = await seal(number);
    fields.numberLast4 = number === null ? null : numberLast4(number);
  }
  if (pin !== undefined) fields.pinEnc = await seal(pin);
  return fields;
}

/** A new card in one of your wallets. Its balance becomes its first `check` entry, written in the same transaction. */
export const createCard = createServerFn({ method: "POST" })
  .validator(cardInputSchema)
  .handler(async ({ data }): Promise<CardView> => {
    const me = await requireUser();
    requireMember(me.id, data.walletId);
    const id = crypto.randomUUID();
    const now = new Date();
    const numberEnc = await seal(data.number);
    const pinEnc = await seal(data.pin);
    getDb().transaction(() => {
      cards.insert(
        {
          id,
          walletId: data.walletId,
          merchant: data.merchant,
          label: data.label,
          numberEnc,
          numberLast4: data.number === null ? null : numberLast4(data.number),
          pinEnc,
          barcode: data.barcode,
          currency: data.currency,
          expiresOn: data.expiresOn,
          noExpiry: data.noExpiry,
          balanceUrl: data.balanceUrl,
          notes: data.notes,
          createdBy: me.id,
        },
        now
      );
      entries.insert(
        {
          id: crypto.randomUUID(),
          cardId: id,
          kind: "check",
          amountCents: data.balanceCents,
          refEntryId: null,
          note: null,
          occurredAt: now.toISOString(),
          createdBy: me.id,
        },
        now
      );
    })();
    return cardView(requireCard(me.id, id));
  });

/** Edit any field but the wallet and the balance (§3.4). */
export const updateCard = createServerFn({ method: "POST" })
  .validator(z.object({ id: Id, patch: cardPatchSchema }))
  .handler(async ({ data }): Promise<CardView> => {
    const me = await requireUser();
    requireCard(me.id, data.id);
    const fields = await columnsOf(data.patch);
    cards.update(data.id, fields);
    return cardView(requireCard(me.id, data.id));
  });

/** Move to another wallet you belong to. The entries and photos go with it. The audit row keeps the old wallet and the name, to tell the people left behind. */
export const moveCard = createServerFn({ method: "POST" })
  .validator(z.object({ id: Id, walletId: Id }))
  .handler(async ({ data }): Promise<CardView> => {
    const me = await requireUser();
    const card = requireCard(me.id, data.id);
    requireMember(me.id, data.walletId);
    if (card.walletId !== data.walletId) {
      getDb().transaction(() => {
        cards.move(card.id, data.walletId);
        audits.insert({
          userId: me.id,
          cardId: card.id,
          action: "move_card",
          at: new Date().toISOString(),
          from: { walletId: card.walletId, cardName: cardName(card) },
        });
      })();
    }
    return cardView(requireCard(me.id, data.id));
  });

/** Archive or unarchive. Only a person sets this; empty and expired cards reach the archive by their status (§3.4). */
export const setArchived = createServerFn({ method: "POST" })
  .validator(z.object({ id: Id, archived: z.boolean() }))
  .handler(async ({ data }): Promise<CardView> => {
    const me = await requireUser();
    requireCard(me.id, data.id);
    cards.setArchived(data.id, data.archived);
    return cardView(requireCard(me.id, data.id));
  });

/** Soft delete, with an audit row. The card leaves every snapshot, and whoever is in its wallet now can restore it. */
export const deleteCard = createServerFn({ method: "POST" })
  .validator(z.object({ id: Id }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    requireCard(me.id, data.id);
    // One time for both: Activity and restoring each ask who was in the wallet by then.
    const now = new Date();
    getDb().transaction(() => {
      cards.softDelete(data.id, now);
      audits.insert({ userId: me.id, cardId: data.id, action: "delete_card", at: now.toISOString() });
    })();
    return { ok: true as const };
  });

/** Every deleted card you may restore, latest first. */
export const listDeletedCards = createServerFn({ method: "GET" }).handler(async (): Promise<DeletedCardView[]> => {
  const me = await requireUser();
  const rows = restorableCards(me.id);
  // The trail is oldest first, so the last delete is the one that stands.
  const deletes = new Map(
    audits
      .viewsFor(rows.map((row) => row.id))
      .filter((audit) => audit.action === "delete_card")
      .map((audit) => [audit.cardId, audit])
  );
  return rows.map((row) => ({
    ...row,
    balanceCents: balanceOf(entries.forCard(row.id)),
    deletedById: deletes.get(row.id)?.userId ?? null,
    deletedByName: deletes.get(row.id)?.userName ?? null,
  }));
});

/** Undo a delete, however long ago, for anyone `restorableCards` shows it to. A card that is already back is a success, recorded once. */
export const restoreCard = createServerFn({ method: "POST" })
  .validator(z.object({ id: Id }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    getDb()
      .transaction(() => {
        const state = restorableState(me.id, data.id);
        if (state === null) throw new NotFoundError();
        if (state === "live") return;
        cards.restore(data.id);
        audits.insert({ userId: me.id, cardId: data.id, action: "restore_card", at: new Date().toISOString() });
      })
      .immediate();
    return { ok: true as const };
  });
