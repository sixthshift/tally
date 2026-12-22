// Shared set-up for the cards tests: a household (Ann owns a wallet Bob is
// in; Eve has her own), cards made through `createCard`, and entries.
import walletRepo from "../../../src/db/models/wallet/repo";
import type { CardView } from "../../../src/domain/card";
import type { NewEntry } from "../../../src/domain/sync";
import { createCard } from "../../../src/server/fns/cards";
import { postEntries } from "../../../src/server/fns/entries";
import { person } from "../../helpers/people";
import { asUser } from "../../helpers/server";

export const NUMBER = "6280001234567890";
export const PIN = "8642";

export async function household() {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const eve = await person("Eve");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  return { ann, bob, eve };
}

/** A card in `walletId` with a known number and PIN and a $50 opening balance. */
export function addCard(who: { cookie: string; walletId: string }, overrides: Record<string, unknown> = {}): Promise<CardView> {
  return asUser(who.cookie)(createCard, {
    merchant: "Coffee Co",
    walletId: who.walletId,
    balanceCents: 5000,
    number: NUMBER.replace(/(.{4})/g, "$1 "),
    pin: PIN,
    ...overrides,
  } as never);
}

let clock = Date.parse("2027-03-12T09:00:00.000Z");

/** A fresh entry for `cardId`, a second later than the last one made. */
export function newEntry(cardId: string, overrides: Partial<NewEntry> = {}): NewEntry {
  clock += 1000;
  return {
    id: crypto.randomUUID(),
    cardId,
    kind: "spend",
    amountCents: 1240,
    refEntryId: null,
    note: null,
    occurredAt: new Date(clock).toISOString(),
    ...overrides,
  };
}

/** Push entries as `cookie`'s user. `loggedBy` is who the phone says logged them; an app from before that field sends none. */
export function post(cookie: string, entries: NewEntry[], loggedBy?: string) {
  return asUser(cookie)(postEntries, { entries, loggedBy });
}

/** Bytes that start like a JPEG and carry a marker to look for. */
export function jpeg(marker = "FRONT-OF-THE-CARD-PLAINTEXT"): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(marker), 0xff, 0xd9]);
}

export function uploadRequest(cookie: string | null, cardId: string, side: string, bytes: Uint8Array, type = "image/jpeg"): Request {
  const form = new FormData();
  form.set("side", side);
  form.set("file", new Blob([bytes as BlobPart], { type }), "photo");
  return new Request(`http://localhost:9977/api/cards/${cardId}/photos`, {
    method: "POST",
    headers: cookie ? { cookie, origin: "http://localhost:9977" } : { origin: "http://localhost:9977" },
    body: form,
  });
}

export function photoRequest(cookie: string | null, photoId: string, method: "GET" | "DELETE" = "GET"): Request {
  return new Request(`http://localhost:9977/api/photos/${photoId}`, { method, headers: cookie ? { cookie, origin: "http://localhost:9977" } : {} });
}

/** A route handler's refusal in the shape `expectSameRefusal` compares. */
export async function routeCall(response: Promise<Response>): Promise<unknown> {
  const res = await response;
  if (res.ok) return res;
  const body = (await res.json()) as { message?: string };
  throw Object.assign(new Error(body.message), { status: res.status });
}
