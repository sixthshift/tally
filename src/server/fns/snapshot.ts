// Everything the signed-in user can see, in one pull (docs/spec.md §6, §8).
// A full snapshot every time: hundreds of cards is kilobytes. No PINs, ever:
// a card says only whether it has one.
import { createServerFn } from "@tanstack/react-start";
import audits from "../../db/models/audit/repo";
import cards from "../../db/models/card/repo";
import entries from "../../db/models/entry/repo";
import wallets from "../../db/models/wallet/repo";
import type { Snapshot } from "../../domain/sync";
import { requireUser } from "../auth/session";
import { walletIdsOf } from "../authz";
import { cardViews } from "../cards/view";

/** How far back the snapshot tells of cards deleted or moved away (§3.6). */
const DEPARTURES_MS = 90 * 86_400_000;

export const getSnapshot = createServerFn({ method: "GET" }).handler(async (): Promise<Snapshot> => {
  const me = await requireUser();
  const now = new Date();
  // Read together, with no await between, so the pieces agree with each other.
  const rows = cards.listIn(walletIdsOf(me.id));
  const cardIds = rows.map((r) => r.id);
  const snapshot = {
    me,
    wallets: wallets.listFor(me.id),
    entries: entries.viewsFor(cardIds),
    audits: audits.viewsFor(cardIds),
    departures: audits.departuresFor(me.id, new Date(now.getTime() - DEPARTURES_MS).toISOString()),
    serverTime: now.toISOString(),
  };
  return { ...snapshot, cards: await cardViews(rows) };
});
