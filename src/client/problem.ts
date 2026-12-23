// The words for a failed call, for the whole app.
import { CANT_REACH } from "./authFetch";
import { isNotFound, OFFLINE_MESSAGE, OfflineError } from "./online";
import { classifyTransportError } from "./sync/port";

/** What to say for "Not found" when the only thing that can have gone is the card. */
export const CARD_GONE = "That card isn't here any more. It may have been deleted, or moved out of your wallets.";

/** How Start's message begins when a call names a server function this server's build doesn't have. */
const UNKNOWN_FUNCTION = "Server function info not found";

/**
 * The words for a failed call: offline, no answer, or the server's own message
 * (written for people, §7.5). The server never says what a "Not found" is
 * about (§7.2), so `gone` does, from what the person was doing.
 */
export function problemText(error: unknown, gone = "That isn't here any more. It may have been changed or removed."): string {
  if (error instanceof OfflineError) return OFFLINE_MESSAGE;
  if (classifyTransportError(error) === "network") return CANT_REACH;
  if (isNotFound(error)) return gone;
  if (error instanceof Error && error.message.startsWith(UNKNOWN_FUNCTION))
    return "This device and the server have different versions of Tally. Open Tally again.";
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}
