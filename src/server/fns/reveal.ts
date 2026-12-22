// Reveal PIN (docs/spec.md §7.3): a fresh passkey assertion, then the PIN,
// an audit row, and a count against 10 reveals per user per 10 minutes.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Assertion, beginCheck, requireCheck } from "../auth/passkeyCheck";
import { requireUser } from "../auth/session";
import { NotFoundError, TooManyRequestsError } from "../core/errors";
import { revealPorts } from "../reveal/ports";

export const REVEAL_LIMIT = { max: 10, windowMs: 10 * 60 * 1000 };

const CardIdInput = z.object({ cardId: z.uuid() });

/**
 * Assertion options for revealing a card's PIN. Issued for any card id
 * without looking it up, so it says nothing about whether the card exists;
 * `revealPin` decides.
 */
export const beginReveal = createServerFn({ method: "POST" })
  .validator(CardIdInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    return beginCheck(me, `reveal:${data.cardId}`);
  });

/**
 * The PIN, once the assertion checks out. In order: a failed assertion is
 * 403; a card that is not yours (or does not exist, or has no PIN) is 404;
 * an 11th reveal inside 10 minutes is 429 and leaves a refusal in the card's
 * history. A reveal that succeeds is audited before the PIN is returned.
 */
export const revealPin = createServerFn({ method: "POST" })
  .validator(z.object({ cardId: z.uuid(), assertion: Assertion }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await requireCheck(me, `reveal:${data.cardId}`, data.assertion);

    const ports = revealPorts();
    const pin = await ports.pinOf(me.id, data.cardId);
    if (pin === null) throw new NotFoundError();

    const now = new Date();
    const since = new Date(now.getTime() - REVEAL_LIMIT.windowMs).toISOString();
    if ((await ports.revealsSince(me.id, since)) >= REVEAL_LIMIT.max) {
      await ports.audit({ userId: me.id, cardId: data.cardId, action: "reveal_pin_refused", at: now.toISOString() });
      throw new TooManyRequestsError("That's 10 PIN reveals in 10 minutes. Try again shortly.");
    }
    await ports.audit({ userId: me.id, cardId: data.cardId, action: "reveal_pin", at: now.toISOString() });
    return { pin };
  });
