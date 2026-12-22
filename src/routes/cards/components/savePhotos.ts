import { deletePhoto, uploadPhoto } from "../../../client/cards";
import { CARD_GONE, problemText } from "../../../client/problem";
import type { PhotoSide } from "../../../domain/card";
import type { PhotoChanges } from "./PhotoFields";

/** Replaced or removed by someone else since the form opened, or its card has gone. */
const PHOTO_GONE = "The photo you removed had already gone. It may have been replaced, so check the card.";

/**
 * Send the form's photo changes once the card itself is saved. Each photo is
 * its own request, so one that fails (too big, not an image) doesn't undo the
 * card: the problem is returned for the page to show as a toast.
 */
export async function savePhotos(cardId: string, changes: PhotoChanges): Promise<string | undefined> {
  const problems: string[] = [];
  for (const id of changes.remove) {
    try {
      await deletePhoto(id);
    } catch (error) {
      problems.push(problemText(error, PHOTO_GONE));
    }
  }
  for (const [side, file] of Object.entries(changes.add) as [PhotoSide, File][]) {
    try {
      await uploadPhoto(cardId, side, file);
    } catch (error) {
      problems.push(`The ${side} photo wasn't saved: ${problemText(error, CARD_GONE)}`);
    }
  }
  return problems.length === 0 ? undefined : problems.join(" ");
}
