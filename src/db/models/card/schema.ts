import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "../auth/schema";
import { wallet } from "../wallet/schema";

export const card = sqliteTable(
  "card",
  {
    id: text("id").primaryKey(),
    walletId: text("wallet_id")
      .notNull()
      .references(() => wallet.id, { onDelete: "cascade" }),
    merchant: text("merchant").notNull(),
    label: text("label"),
    /** Ciphertext (src/server/crypto/). */
    numberEnc: text("number_enc"),
    numberLast4: text("number_last4"),
    /** Ciphertext (src/server/crypto/). Never leaves the server but through PIN reveal. */
    pinEnc: text("pin_enc"),
    barcode: text("barcode", { enum: ["code128", "qr", "ean13", "none"] })
      .notNull()
      .default("code128"), // CHECK in the SQL
    currency: text("currency").notNull().default("AUD"),
    expiresOn: text("expires_on"),
    balanceUrl: text("balance_url"),
    notes: text("notes"),
    archivedAt: text("archived_at"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    /** A person said it never expires. Never true beside `expires_on`. */
    noExpiry: integer("no_expiry", { mode: "boolean" }).notNull().default(false), // CHECK in the SQL
  },
  (t) => [index("card_wallet_id").on(t.walletId), check("card_number_pair", sql`(${t.numberEnc} IS NULL) = (${t.numberLast4} IS NULL)`)]
);
