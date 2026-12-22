import { z } from "zod";

export const BARCODES = ["code128", "qr", "ean13", "none"] as const;
export type Barcode = (typeof BARCODES)[number];

export const PHOTO_SIDES = ["front", "back"] as const;
export type PhotoSide = (typeof PHOTO_SIDES)[number];

/** "" and whitespace-only become null, so an empty optional field is stored as absent. */
function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));
}

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real `YYYY-MM-DD` date: 2027-02-30 is refused. */
const calendarDate = z
  .string()
  .regex(CALENDAR_DATE, "Use YYYY-MM-DD")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year!, month! - 1, day!));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
  }, "Not a real date");

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "Use an http or https link");

/**
 * The fields of a card a person can edit (docs/spec.md §3.2, §3.4): everything
 * but the wallet (changed by moving) and the balance (changed only by entries).
 */
export const cardFieldsSchema = z.object({
  merchant: z.string().trim().min(1).max(80),
  label: optionalText(80),
  /** Spaces (any whitespace) are stripped before the length check. */
  number: z
    .string()
    .transform((value) => value.replace(/\s+/g, ""))
    .pipe(z.string().max(64))
    .nullish()
    .transform((value) => (value ? value : null)),
  /** Kept exactly as typed — a secret is not trimmed — except that "" means no PIN. */
  pin: z
    .string()
    .max(16)
    .nullish()
    .transform((value) => (value ? value : null)),
  barcode: z.enum(BARCODES),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code"),
  expiresOn: calendarDate.nullish().transform((value) => value ?? null),
  /** A person said the card never expires. Never inferred from a missing date. */
  noExpiry: z.boolean(),
  balanceUrl: z
    .union([z.literal(""), httpUrl])
    .nullish()
    .transform((value) => (value ? value : null)),
  notes: optionalText(1000),
});

const oneExpiry = (card: { expiresOn?: string | null; noExpiry?: boolean }) => !(card.expiresOn && card.noExpiry);
const ONE_EXPIRY = { message: "A card can't have both an expiry date and no expiry", path: ["noExpiry"] };

/**
 * What `createCard` takes: the fields, the wallet, and the balance that becomes
 * the card's first check. Barcode defaults to Code 128 and currency to AUD.
 * `noExpiry` defaults to false: an app from before the field sends neither it
 * nor a date when nobody answered, and that is stored as not recorded.
 */
export const cardInputSchema = cardFieldsSchema
  .extend({
    barcode: cardFieldsSchema.shape.barcode.default("code128"),
    currency: cardFieldsSchema.shape.currency.default("AUD"),
    noExpiry: cardFieldsSchema.shape.noExpiry.default(false),
    walletId: z.uuid(),
    balanceCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  })
  .refine(oneExpiry, ONE_EXPIRY);

/**
 * What `updateCard` takes as its patch: any of the editable fields. No defaults,
 * so a field left out stays as it is; null (or "") clears an optional one.
 */
export const cardPatchSchema = cardFieldsSchema.partial().refine(oneExpiry, ONE_EXPIRY);

/** A parsed, normalised card input. */
export type CardInput = z.output<typeof cardInputSchema>;
/** A parsed, normalised edit. */
export type CardPatch = z.output<typeof cardPatchSchema>;
