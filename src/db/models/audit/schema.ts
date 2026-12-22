import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "../auth/schema";
import { card } from "../card/schema";
import { wallet } from "../wallet/schema";

export const AUDIT_ACTIONS = ["reveal_pin", "reveal_pin_refused", "delete_card", "move_card", "restore_card"] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const audit = sqliteTable(
  "audit",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    action: text("action", { enum: AUDIT_ACTIONS }).notNull(), // CHECK in the SQL
    cardId: text("card_id")
      .notNull()
      .references(() => card.id, { onDelete: "cascade" }),
    at: text("at").notNull(),
    /** On a move only: the wallet the card left, and its name at that moment. Both or neither, by a CHECK in the SQL. */
    fromWalletId: text("from_wallet_id").references(() => wallet.id),
    cardName: text("card_name"),
  },
  (t) => [index("audit_card_id").on(t.cardId, t.at), index("audit_user_action_at").on(t.userId, t.action, t.at)]
);
