// The online-only things you do to a card (docs/spec.md §3.2, §3.4, §7.3):
// add, edit, move, archive, delete, restore, photos, and Reveal PIN. Each goes
// straight to the server through `online()`, so offline it fails at once with
// `OfflineError`, and a success is followed by a sync that brings the change
// into the local copy. Pages call these and show a failure with `problemText`
// (./problem.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import type { CardInput, CardPatch, CardView, DeletedCardView, PhotoSide } from "../domain/card";
import { createCard, deleteCard, listDeletedCards, moveCard, restoreCard, setArchived, updateCard } from "../server/fns/cards";
import { beginReveal, revealPin } from "../server/fns/reveal";
import { syncNow } from "./data";
import { isOnline, OfflineError, online } from "./online";
import { confirmWithPasskey } from "./passkeyCheck";
import { problemText } from "./problem";

/** What the add-card form sends: the schema's input, before zod's defaults. */
export type NewCard = Omit<CardInput, "barcode" | "currency"> & Partial<Pick<CardInput, "barcode" | "currency">>;

export const addCard = online((input: NewCard): Promise<CardView> => createCard({ data: input as CardInput }));
export const editCard = online((id: string, patch: CardPatch): Promise<CardView> => updateCard({ data: { id, patch } }));
export const moveCardTo = online((id: string, walletId: string): Promise<CardView> => moveCard({ data: { id, walletId } }));
export const archiveCard = online((id: string, archived: boolean): Promise<CardView> => setArchived({ data: { id, archived } }));
export const removeCard = online((id: string): Promise<{ ok: true }> => deleteCard({ data: { id } }));

export const bringBackCard = online((id: string): Promise<{ ok: true }> => restoreCard({ data: { id } }));

/** The deleted cards you could restore. Fetched each time, never kept on the phone. A read, so unlike `online()` it starts no sync. */
export async function fetchDeletedCards(): Promise<DeletedCardView[]> {
  if (!isOnline()) throw new OfflineError();
  return listDeletedCards();
}

async function readRefusal(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => ({}))) as { message?: unknown };
  return new Error(typeof body.message === "string" ? body.message : "That photo couldn't be saved. Try again.");
}

/** Add or replace a card's front or back photo (POST /api/cards/:id/photos). */
export const uploadPhoto = online(async (cardId: string, side: PhotoSide, file: Blob): Promise<CardView> => {
  const form = new FormData();
  form.set("side", side);
  form.set("file", file);
  const response = await fetch(`/api/cards/${encodeURIComponent(cardId)}/photos`, { method: "POST", body: form, credentials: "same-origin" });
  if (!response.ok) throw await readRefusal(response);
  return (await response.json()) as CardView;
});

export const deletePhoto = online(async (photoId: string): Promise<void> => {
  const response = await fetch(`/api/photos/${encodeURIComponent(photoId)}`, { method: "DELETE", credentials: "same-origin" });
  if (!response.ok) throw await readRefusal(response);
});

/** Where a photo is served from. Decrypted on request, never cached (§8), so it needs a connection. */
export function photoUrl(photoId: string): string {
  return `/api/photos/${encodeURIComponent(photoId)}`;
}

/** A fresh passkey assertion, then the PIN (§7.3). Throws with a message to show. */
export async function fetchPin(cardId: string): Promise<string> {
  const optionsJSON = await online(() => beginReveal({ data: { cardId } }))();
  const assertion = await confirmWithPasskey(optionsJSON);
  try {
    const { pin } = await revealPin({ data: { cardId, assertion: assertion as never } });
    return pin;
  } finally {
    // The reveal (or its refusal) is now in the card's history.
    void syncNow();
  }
}

/** The server says the same whether the PIN or its card has gone. */
const PIN_GONE = "That PIN isn't here any more. It may have been removed, or the card deleted or moved.";

/** How long a revealed PIN stays on screen (§7.3). */
export const PIN_SHOWN_MS = 30_000;

export type PinReveal = { phase: "hidden" } | { phase: "asking" } | { phase: "shown"; pin: string; secondsLeft: number } | { phase: "failed"; message: string };

/**
 * Reveal PIN's state. The PIN lives only in this hook's memory: shown for 30
 * seconds, then forgotten. It is forgotten sooner when Hide is pressed, when
 * the app goes to the background, or when the page closes. One that arrives in
 * the background is never shown. Never stored.
 */
export function usePinReveal(cardId: string) {
  const [state, setState] = useState<PinReveal>({ phase: "hidden" });
  const run = useRef(0);

  const hide = useCallback(() => {
    run.current += 1;
    setState({ phase: "hidden" });
  }, []);

  const reveal = useCallback(async () => {
    const mine = ++run.current;
    setState({ phase: "asking" });
    try {
      const pin = await fetchPin(cardId);
      if (run.current !== mine) return;
      // Nobody is looking, and whoever looks next may not be the one who asked.
      if (document.visibilityState === "hidden") return hide();
      setState({ phase: "shown", pin, secondsLeft: PIN_SHOWN_MS / 1000 });
    } catch (error) {
      if (run.current === mine) setState({ phase: "failed", message: problemText(error, PIN_GONE) });
    }
  }, [cardId, hide]);

  const shown = state.phase === "shown";
  useEffect(() => {
    if (!shown) return;
    const started = Date.now();
    const hideTimer = setTimeout(hide, PIN_SHOWN_MS);
    const tick = setInterval(() => {
      const left = Math.max(0, Math.ceil((PIN_SHOWN_MS - (Date.now() - started)) / 1000));
      setState((current) => (current.phase === "shown" ? { ...current, secondsLeft: left } : current));
    }, 1000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") hide();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(hideTimer);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [shown, hide]);

  return { state, reveal, hide };
}

const LAST_WALLET_KEY = "tally:last-wallet";

/** The wallet a new card goes in by default: the last one used (§3.2). Per phone, a convenience only. */
export function lastWalletId(): string | undefined {
  try {
    return localStorage.getItem(LAST_WALLET_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberWallet(walletId: string): void {
  try {
    localStorage.setItem(LAST_WALLET_KEY, walletId);
  } catch {
    // Storage blocked: the default just won't stick.
  }
}

/** Copy text to the clipboard. Resolves to whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
