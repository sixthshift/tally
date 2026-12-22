import type { Database } from "bun:sqlite";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { PhotoSide } from "../../../domain/card";
import { lazy } from "../../../lib/lazy";
import { getDb } from "../../../server/core/db";
import { orm } from "../../connection/client";
import { nowIso } from "../columns";
import { cardPhoto, type PhotoContentType } from "./schema";

export type PhotoRow = { id: string; cardId: string; side: PhotoSide; contentType: PhotoContentType; createdAt: string };

const columns = { id: cardPhoto.id, cardId: cardPhoto.cardId, side: cardPhoto.side, contentType: cardPhoto.contentType, createdAt: cardPhoto.createdAt };

/** Photo rows. The bytes are files the caller manages; reads take card ids already scoped to the user. */
export function photoRepository(db: Database) {
  const dz = orm(db);

  return {
    /** A photo by id, whoever's: the caller checks its card before using it. */
    get(id: string): PhotoRow | null {
      return dz.select(columns).from(cardPhoto).where(eq(cardPhoto.id, id)).get() ?? null;
    },

    forCards(cardIds: readonly string[]): PhotoRow[] {
      if (cardIds.length === 0) return [];
      return dz
        .select(columns)
        .from(cardPhoto)
        .where(inArray(cardPhoto.cardId, [...cardIds]))
        .orderBy(asc(cardPhoto.side))
        .all();
    },

    /**
     * Store a photo as the card's only one of its side. Returns the id of the
     * photo it replaced, if any, so the caller can remove that file.
     */
    replace(row: Omit<PhotoRow, "createdAt">, now: Date = new Date()): string | null {
      return db.transaction(() => {
        const old = dz
          .delete(cardPhoto)
          .where(and(eq(cardPhoto.cardId, row.cardId), eq(cardPhoto.side, row.side)))
          .returning({ id: cardPhoto.id })
          .all();
        dz.insert(cardPhoto)
          .values({ ...row, createdAt: nowIso(now) })
          .run();
        return old[0]?.id ?? null;
      })();
    },

    delete(id: string): boolean {
      return dz.delete(cardPhoto).where(eq(cardPhoto.id, id)).returning({ id: cardPhoto.id }).all().length > 0;
    },
  };
}

export type PhotoRepository = ReturnType<typeof photoRepository>;

/** The repository over the application database. Tests build their own with `photoRepository(db)`. */
export default lazy(getDb, photoRepository);
