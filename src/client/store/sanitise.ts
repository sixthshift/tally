// What the phone keeps of a snapshot: every field the pages read, copied one by
// one, and nothing else. A field the server adds later (or sends by mistake,
// such as a PIN) is dropped rather than written to IndexedDB (docs/spec.md §6,
// §7.3). Adding a field to a view type means adding it here too; the types
// below fail to compile until it is.
import type { CardView } from "../../domain/card";
import type { Entry } from "../../domain/ledger";
import type { AuditView, Departure, EntryView, Snapshot } from "../../domain/sync";
import type { MemberView, WalletView } from "../../domain/wallet";

function card(c: CardView): CardView {
  return {
    id: c.id,
    walletId: c.walletId,
    merchant: c.merchant,
    label: c.label,
    number: c.number,
    hasPin: c.hasPin,
    barcode: c.barcode,
    currency: c.currency,
    expiresOn: c.expiresOn,
    noExpiry: c.noExpiry,
    balanceUrl: c.balanceUrl,
    notes: c.notes,
    archivedAt: c.archivedAt,
    photos: c.photos.map((p) => ({ id: p.id, side: p.side })),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function member(m: MemberView): MemberView {
  return { userId: m.userId, name: m.name, role: m.role };
}

function wallet(w: WalletView): WalletView {
  return { id: w.id, name: w.name, role: w.role, members: w.members.map(member), createdAt: w.createdAt };
}

/** One entry, with its author's name. Also used for the outbox. */
export function entryView(e: Entry & { createdByName: string }): EntryView {
  return {
    id: e.id,
    cardId: e.cardId,
    kind: e.kind,
    amountCents: e.amountCents,
    refEntryId: e.refEntryId,
    note: e.note,
    occurredAt: e.occurredAt,
    createdBy: e.createdBy,
    createdByName: e.createdByName,
  };
}

function audit(a: AuditView): AuditView {
  return { id: a.id, cardId: a.cardId, userId: a.userId, userName: a.userName, action: a.action, at: a.at };
}

function departure(d: Departure): Departure {
  return { id: d.id, action: d.action, name: d.name, userId: d.userId, userName: d.userName, at: d.at };
}

/** The snapshot as it is stored: known fields only. Pure. */
export function sanitiseSnapshot(s: Snapshot): Snapshot {
  return {
    me: { id: s.me.id, name: s.me.name, isAdmin: s.me.isAdmin },
    wallets: s.wallets.map(wallet),
    cards: s.cards.map(card),
    entries: s.entries.map(entryView),
    audits: s.audits.map(audit),
    departures: s.departures?.map(departure),
    serverTime: s.serverTime,
  };
}
