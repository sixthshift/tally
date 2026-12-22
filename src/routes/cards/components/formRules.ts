// The add and edit card form's rules (docs/spec.md §3.2, §3.4), apart from its
// markup: the values as typed, what's wrong with them, and what to send.
// The server validates again with the same schema; this is so the person
// hears about a mistake beside the field instead of after a round trip.

import type { NewCard } from "../../../client/cards";
import { type Barcode, type CardPatch, type CardWithBalance, cardFieldsSchema, type Expiry, expiryOf } from "../../../domain/card";
import { parseDollars } from "../../../lib/money";

export type CardFormValues = {
  merchant: string;
  /** Dollars as typed. Add only. */
  balance: string;
  number: string;
  /** Add: the PIN. Edit: a new PIN, or empty to keep the one it has. */
  pin: string;
  /** Edit only: take the PIN away. */
  removePin: boolean;
  /** Empty until the person answers: adding a card has no default (spec §3.2). */
  expiry: Expiry | "";
  /** `YYYY-MM-DD`, from the date input. Counts only when `expiry` is `date`. */
  expiresOn: string;
  barcode: Barcode;
  walletId: string;
  label: string;
  balanceUrl: string;
  notes: string;
};

export type CardFormField = keyof CardFormValues;
export type CardFormErrors = Partial<Record<CardFormField, string>>;

/** Under Add card's Wallet field when the wallet it held is no longer one of yours. */
export const WALLET_GONE = "The wallet you chose has gone. Choose another.";

export function emptyValues(walletId: string): CardFormValues {
  return {
    merchant: "",
    balance: "",
    number: "",
    pin: "",
    removePin: false,
    expiry: "",
    expiresOn: "",
    barcode: "code128",
    walletId,
    label: "",
    balanceUrl: "",
    notes: "",
  };
}

export function valuesOf(card: CardWithBalance): CardFormValues {
  return {
    merchant: card.merchant,
    balance: "",
    number: card.number ?? "",
    pin: "",
    removePin: false,
    expiry: expiryOf(card),
    expiresOn: card.expiresOn ?? "",
    barcode: card.barcode,
    walletId: card.walletId,
    label: card.label ?? "",
    balanceUrl: card.balanceUrl ?? "",
    notes: card.notes ?? "",
  };
}

/** The first problem with each field, in the schema's words where they read well. */
function fieldErrors(values: CardFormValues, mode: "add" | "edit"): CardFormErrors {
  const errors: CardFormErrors = {};
  if (values.merchant.trim() === "") errors.merchant = "Enter the shop or brand on the card.";
  else if (values.merchant.trim().length > 80) errors.merchant = "Keep it under 80 characters.";
  if (mode === "add") {
    const cents = parseDollars(values.balance);
    if (values.balance.trim() === "") errors.balance = "Enter what's on the card, such as 50.";
    else if (cents === null) errors.balance = "Enter dollars and cents, such as 37.60.";
  }
  if (values.number.replace(/\s+/g, "").length > 64) errors.number = "That's longer than any card number.";
  if (values.pin.length > 16) errors.pin = "A PIN is at most 16 characters.";
  if (values.expiry === "") errors.expiry = "Choose one. If the card doesn't say, choose Not sure.";
  else if (values.expiry === "date" && !cardFieldsSchema.shape.expiresOn.safeParse(values.expiresOn).success)
    errors.expiresOn = "Enter the date, or choose Not sure.";
  if (mode === "add" && values.walletId === "") errors.walletId = WALLET_GONE;
  if (values.balanceUrl.trim() !== "" && !cardFieldsSchema.shape.balanceUrl.safeParse(values.balanceUrl.trim()).success) {
    errors.balanceUrl = "Use the full address, starting https://";
  }
  if (values.label.trim().length > 80) errors.label = "Keep it under 80 characters.";
  if (values.notes.trim().length > 1000) errors.notes = "Keep notes under 1,000 characters.";
  return errors;
}

/** The fields both modes send, normalised as the schema would. */
function fields(values: CardFormValues) {
  return {
    merchant: values.merchant.trim(),
    label: values.label.trim() || null,
    number: values.number.replace(/\s+/g, "") || null,
    barcode: values.barcode,
    expiresOn: values.expiry === "date" ? values.expiresOn : null,
    noExpiry: values.expiry === "none",
    balanceUrl: values.balanceUrl.trim() || null,
    notes: values.notes.trim() || null,
  };
}

export type AddResult = { ok: true; input: NewCard } | { ok: false; errors: CardFormErrors };

export function toNewCard(values: CardFormValues): AddResult {
  const errors = fieldErrors(values, "add");
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    input: { ...fields(values), pin: values.pin || null, walletId: values.walletId, balanceCents: parseDollars(values.balance)!, currency: "AUD" },
  };
}

export type EditResult = { ok: true; patch: CardPatch } | { ok: false; errors: CardFormErrors };

/** What toPatch needs after a save that failed once sent: what every such save carried, and the card as last synced. */
export type EditRetry = { sent: readonly CardPatch[]; latest: CardFields };

type CardFields = Pick<CardWithBalance, "merchant" | "label" | "number" | "barcode" | "expiresOn" | "noExpiry" | "balanceUrl" | "notes">;

/** Expiry is one answer in two fields, so they go together. */
const FIELD_GROUPS = [["merchant"], ["label"], ["number"], ["barcode"], ["expiresOn", "noExpiry"], ["balanceUrl"], ["notes"]] as const;

/**
 * Only what changed, so an edit never rewrites a field someone else just changed.
 *
 * A save that seemed to fail may have reached the server, so a field it carried
 * is sent again even when it is back at the original. Not if the latest synced
 * value is neither the original nor one of ours, though: someone else has set
 * it since. The PIN can't be put back: the phone never knew the old one.
 */
export function toPatch(values: CardFormValues, card: CardWithBalance, retry?: EditRetry): EditResult {
  const errors = fieldErrors(values, "edit");
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const next = fields(values);
  const patch: CardPatch = {};
  for (const group of FIELD_GROUPS) {
    const same = (a: Partial<CardFields>, b: Partial<CardFields>) => group.every((field) => a[field] === b[field]);
    const ours = retry?.sent.filter((sent) => group[0] in sent) ?? [];
    const putBack = retry !== undefined && ours.length > 0 && [card, ...ours].some((known) => same(known, retry.latest));
    if (!same(next, card) || putBack) for (const field of group) Object.assign(patch, { [field]: next[field] });
  }
  if (values.removePin) patch.pin = null;
  else if (values.pin !== "") patch.pin = values.pin;
  return { ok: true, patch };
}

/** Merchants already used, for the merchant field's suggestions (§3.2): each once, by name. */
export function merchantSuggestions(cards: readonly { merchant: string }[]): string[] {
  const seen = new Map<string, string>();
  for (const { merchant } of cards) {
    const key = merchant.toLowerCase();
    if (!seen.has(key)) seen.set(key, merchant);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "en-AU", { sensitivity: "base" }));
}
