import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "../auth/schema";
import { wallet } from "../wallet/schema";

export const invite = sqliteTable(
  "invite",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["wallet", "device", "setup"] }).notNull(), // CHECK in the SQL
    tokenHash: text("token_hash").notNull().unique(),
    walletId: text("wallet_id").references(() => wallet.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: text("expires_at").notNull(),
    usedAt: text("used_at"),
    usedBy: text("used_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [index("invite_wallet_id").on(t.walletId)]
);
