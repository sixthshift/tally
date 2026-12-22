import { type AnySQLiteColumn, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { ENTRY_KINDS } from "../../../domain/ledger";
import { user } from "../auth/schema";
import { card } from "../card/schema";

/** Append-only: never updated, never deleted (docs/spec.md §4). */
export const entry = sqliteTable(
  "entry",
  {
    id: text("id").primaryKey(),
    cardId: text("card_id")
      .notNull()
      .references(() => card.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ENTRY_KINDS }).notNull(), // CHECK in the SQL
    amountCents: integer("amount_cents").notNull(),
    refEntryId: text("ref_entry_id").references((): AnySQLiteColumn => entry.id),
    note: text("note"),
    occurredAt: text("occurred_at").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    receivedAt: text("received_at").notNull(),
  },
  (t) => [index("entry_card_id").on(t.cardId, t.occurredAt)]
);
