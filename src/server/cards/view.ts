// A stored card turned into what members see (docs/spec.md §8): the number
// decrypted, the PIN reduced to whether there is one.
import type { CardRow } from "../../db/models/card/repo";
import photos, { type PhotoRow } from "../../db/models/photo/repo";
import type { CardView } from "../../domain/card";
import { decryptString } from "../crypto";

/** Views of `rows`, in the same order. Decrypts each number; never touches a PIN. */
export async function cardViews(rows: readonly CardRow[]): Promise<CardView[]> {
  const byCard = new Map<string, PhotoRow[]>();
  for (const photo of photos.forCards(rows.map((r) => r.id))) {
    const list = byCard.get(photo.cardId) ?? [];
    list.push(photo);
    byCard.set(photo.cardId, list);
  }
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      walletId: row.walletId,
      merchant: row.merchant,
      label: row.label,
      number: row.numberEnc === null ? null : await decryptString(row.numberEnc),
      hasPin: row.pinEnc !== null,
      barcode: row.barcode,
      currency: row.currency,
      expiresOn: row.expiresOn,
      noExpiry: row.noExpiry,
      balanceUrl: row.balanceUrl,
      notes: row.notes,
      archivedAt: row.archivedAt,
      photos: (byCard.get(row.id) ?? []).map(({ id, side }) => ({ id, side })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }))
  );
}

export async function cardView(row: CardRow): Promise<CardView> {
  const [view] = await cardViews([row]);
  return view!;
}
