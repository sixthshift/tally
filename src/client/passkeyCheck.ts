// The browser half of a passkey check (src/server/auth/passkeyCheck.ts): ask
// this device's passkey to sign the server's challenge. Revealing a PIN,
// making a device link, removing a passkey and signing out your other devices
// all start here.
import { type PublicKeyCredentialRequestOptionsJSON, startAuthentication } from "@simplewebauthn/browser";

export const CHECK_CANCELLED = "The passkey check was cancelled.";

/** Sign `optionsJSON` with a passkey on this device. Throws with a message to show when the person cancels. */
export async function confirmWithPasskey(optionsJSON: PublicKeyCredentialRequestOptionsJSON): Promise<Awaited<ReturnType<typeof startAuthentication>>> {
  try {
    return await startAuthentication({ optionsJSON });
  } catch (error) {
    if (error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError")) throw new Error(CHECK_CANCELLED);
    throw error;
  }
}
