import { index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "../auth/schema";

export const wallet = sqliteTable("wallet", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
  deletedAt: text("deleted_at"),
});

export const walletMember = sqliteTable(
  "wallet_member",
  {
    walletId: text("wallet_id")
      .notNull()
      .references(() => wallet.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner", "member"] }).notNull(), // CHECK in the SQL
    createdAt: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.walletId, t.userId] }), index("wallet_member_user_id").on(t.userId)]
);
