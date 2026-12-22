// What the pages see, worked out from the local copy (docs/spec.md §5, §9).
import { describe, expect, test } from "vitest";
import { snapshotView } from "../../src/client/store/view";
import type { EntryView, Snapshot } from "../../src/domain/sync";
import { ANN, BOB, card, check, WALLET_ID } from "./fakes";

const TODAY = "2026-10-24";

function snapshot(cards: Snapshot["cards"], entries: EntryView[]): Snapshot {
  return { me: ANN, wallets: [], cards, entries, audits: [], serverTime: "2026-10-24T00:00:00.000Z" };
}

function spend(cardId: string, amountCents: number, at: string, by = ANN): EntryView {
  return { ...check(cardId, 0, by), kind: "spend", amountCents, occurredAt: at };
}

describe("snapshotView", () => {
  test("loading with no copy: no cards, no one", () => {
    const view = snapshotView({ status: "loading", outbox: [] }, TODAY);
    expect(view).toMatchObject({ status: "loading", me: undefined, wallets: [], cards: [], audits: [] });
    expect(view.entriesFor("anything")).toEqual([]);
  });

  test("balances count the outbox at once, and an entry in both counts once", () => {
    const myer = card("Myer");
    const start = check(myer.id, 5000);
    const accepted = spend(myer.id, 1000, "2026-10-02T00:00:00.000Z");
    const pending = spend(myer.id, 240, "2026-10-03T00:00:00.000Z");
    const view = snapshotView({ status: "ready", snapshot: snapshot([myer], [start, accepted]), outbox: [accepted, pending] }, TODAY);
    expect(view.cards[0]).toMatchObject({ id: myer.id, balanceCents: 3760, status: "active", daysToExpiry: null });
    const rows = view.entriesFor(myer.id);
    expect(rows.map((r) => [r.id, r.pending, r.balanceAfterCents])).toEqual([
      [pending.id, true, 3760],
      [accepted.id, false, 4000],
      [start.id, false, 5000],
    ]);
    expect(view.entriesFor(myer.id)).toBe(rows);
  });

  test("cards come sorted by merchant, with status and days to expiry", () => {
    const zara = card("zara", { expiresOn: "2026-11-03" });
    const coles = card("Coles", { expiresOn: "2026-10-01" });
    const apple = card("Apple", { archivedAt: "2026-10-10T00:00:00.000Z" });
    const view = snapshotView(
      { status: "ready", snapshot: snapshot([zara, coles, apple], [check(zara.id, 100), check(coles.id, 100), check(apple.id, 0)]), outbox: [] },
      TODAY
    );
    expect(view.cards.map((c) => [c.merchant, c.status, c.daysToExpiry])).toEqual([
      ["Apple", "archived", null],
      ["Coles", "expired", -23],
      ["zara", "expiring", 10],
    ]);
  });

  test("a voided entry says who undid it", () => {
    const myer = card("Myer", { walletId: WALLET_ID });
    const start = check(myer.id, 5000);
    const s = spend(myer.id, 1000, "2026-10-02T00:00:00.000Z");
    const undo: EntryView = { ...check(myer.id, 0, BOB), kind: "void", refEntryId: s.id, occurredAt: "2026-10-02T00:01:00.000Z" };
    const view = snapshotView({ status: "ready", snapshot: snapshot([myer], [start, s, undo]), outbox: [] }, TODAY);
    expect(view.cards[0]!.balanceCents).toBe(5000);
    expect(view.entriesFor(myer.id).find((r) => r.id === s.id)).toMatchObject({ voided: true, voidedBy: "Bob" });
  });
});
