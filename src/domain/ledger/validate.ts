import { type Entry, voidedIds } from "./entry";

export type EntryRejection =
  /** `amountCents` isn't a safe integer. */
  | "amount_not_integer"
  /** A spend or top-up of 0 or less. */
  | "amount_not_positive"
  /** A check below 0. */
  | "amount_negative"
  /** A void whose amount isn't 0. */
  | "void_amount_not_zero"
  /** A void with no `refEntryId`. */
  | "void_missing_ref"
  /** A check, spend or top-up that carries a `refEntryId`. */
  | "unexpected_ref"
  /** The void names no entry on this card. Same code whether the id is unknown or on another card. */
  | "void_target_not_found"
  /** The void names another void (docs/spec.md §5). */
  | "void_of_void"
  /** The void names an entry that is already voided. */
  | "void_target_already_voided"
  /** `occurredAt` isn't a timestamp, so the entry has no place in ledger order. */
  | "bad_occurred_at";

export type EntryValidation = { ok: true } | { ok: false; reason: EntryRejection };

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Whether `entry` may join a ledger that already holds `existing` (entries of
 * any cards). Checking an id that is already stored is the caller's job: an
 * upload that repeats one is a success, not a rejection (docs/spec.md §6).
 */
export function validateEntry(entry: Entry, existing: readonly Entry[]): EntryValidation {
  if (!ISO_TIMESTAMP.test(entry.occurredAt) || Number.isNaN(Date.parse(entry.occurredAt))) return reject("bad_occurred_at");
  if (!Number.isSafeInteger(entry.amountCents)) return reject("amount_not_integer");

  switch (entry.kind) {
    case "spend":
    case "topup":
      if (entry.amountCents <= 0) return reject("amount_not_positive");
      if (entry.refEntryId !== null) return reject("unexpected_ref");
      return { ok: true };
    case "check":
      if (entry.amountCents < 0) return reject("amount_negative");
      if (entry.refEntryId !== null) return reject("unexpected_ref");
      return { ok: true };
    case "void": {
      if (entry.amountCents !== 0) return reject("void_amount_not_zero");
      if (entry.refEntryId === null) return reject("void_missing_ref");
      const target = existing.find((candidate) => candidate.id === entry.refEntryId);
      if (!target || target.cardId !== entry.cardId) return reject("void_target_not_found");
      if (target.kind === "void") return reject("void_of_void");
      if (voidedIds(existing).has(target.id)) return reject("void_target_already_voided");
      return { ok: true };
    }
  }
}

function reject(reason: EntryRejection): EntryValidation {
  return { ok: false, reason };
}
