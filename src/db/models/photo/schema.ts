import { sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { card } from "../card/schema";

export const PHOTO_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"] as const;
export type PhotoContentType = (typeof PHOTO_CONTENT_TYPES)[number];

/** A photo's row; its bytes are an encrypted file at DATA_DIR/photos/<id>. */
export const cardPhoto = sqliteTable(
  "card_photo",
  {
    id: text("id").primaryKey(),
    cardId: text("card_id")
      .notNull()
      .references(() => card.id, { onDelete: "cascade" }),
    side: text("side", { enum: ["front", "back"] }).notNull(), // CHECK in the SQL
    contentType: text("content_type", { enum: PHOTO_CONTENT_TYPES }).notNull(), // CHECK in the SQL
    createdAt: text("created_at").notNull(),
  },
  (t) => [unique().on(t.cardId, t.side)]
);
