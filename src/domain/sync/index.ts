// What sync moves between the phone and the server (docs/spec.md §6, §8):
// the full snapshot the client pulls, and the entries it pushes.
// Contract shared by src/server/fns/{snapshot,entries}.ts and src/client/.
import { z } from "zod";
import type { CardView } from "../card";
import { ENTRY_KINDS, type Entry, type EntryRejection } from "../ledger";
import type { WalletView } from "../wallet";

/** A card's audit line as members see it: who did what, when. */
export type AuditView = {
  id: string;
  cardId: string;
  userId: string;
  userName: string;
  action: "reveal_pin" | "reveal_pin_refused" | "delete_card" | "move_card" | "restore_card";
  at: string;
};

/**
 * A card that left the user's sight in the last 90 days: who deleted it, or
 * moved it to a wallet they aren't in (docs/spec.md §3.6). `name` is as the
 * card was then. It never says which wallet it went to.
 */
export type Departure = {
  id: string;
  action: "delete_card" | "move_card";
  name: string;
  userId: string;
  userName: string;
  at: string;
};

/** An entry as members see it: the ledger's entry plus who made it, by name. */
export type EntryView = Entry & { createdByName: string };

/** Everything the signed-in user can see. No PINs, ever. */
export type Snapshot = {
  me: { id: string; name: string; isAdmin: boolean };
  wallets: WalletView[];
  /** Active and archived cards; deleted ones are absent. */
  cards: CardView[];
  entries: EntryView[];
  audits: AuditView[];
  /** Missing from a copy the phone stored before this existed. */
  departures?: Departure[];
  serverTime: string;
};

/** One entry as the client sends it: the id and the clock are the client's. */
export const NewEntrySchema = z.object({
  id: z.uuid(),
  cardId: z.uuid(),
  kind: z.enum(ENTRY_KINDS),
  amountCents: z.number().int(),
  refEntryId: z.uuid().nullable(),
  note: z.string().trim().max(200).nullable(),
  occurredAt: z.iso.datetime(),
});
export type NewEntry = z.infer<typeof NewEntrySchema>;

/**
 * `loggedBy` is who the phone says logged the batch. It is only compared with
 * the session, never used as the author. Optional, because an app from before
 * it existed can go on running after a deploy.
 */
export const PostEntriesInput = z.object({ entries: z.array(NewEntrySchema).max(200), loggedBy: z.uuid().optional() });
/** What this version of the app sends: always says whose entries they are. */
export type PostEntriesBatch = { entries: NewEntry[]; loggedBy: string };

/** The refusal of a batch logged by someone other than the session's user. */
export const OTHER_USER_MESSAGE = "Someone else logged these entries";

/** Why the server refused an entry: the ledger's own reasons, plus access. */
export type PostRejection = EntryRejection | "not_found";

export type PostEntriesResult = {
  accepted: string[];
  rejected: { id: string; reason: PostRejection }[];
  /** The accepted entries whose card is deleted, by itself or with its wallet: they count if it is restored. Left out when there are none. */
  onDeleted?: string[];
};
