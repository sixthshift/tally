// The encryption key (docs/spec.md §7.4), imported for WebCrypto. The key's
// bytes, and the rules for when it may be missing, come from the one reader
// of TALLY_SECRET_KEY in src/server/core/config.ts. Never stored in the database.
import { KeyConfigError, keyRequired, secretKeyBytes } from "../core/config";

export { KeyConfigError };

let cached: { raw: string | undefined; production: boolean; key: Promise<CryptoKey> } | undefined;

/** Throws a `KeyConfigError` if the key is missing in production or malformed anywhere. */
export function assertKeyConfigured(): void {
  secretKeyBytes();
}

/** The AES-256-GCM key, imported once per environment value. */
export function encryptionKey(): Promise<CryptoKey> {
  const raw = process.env.TALLY_SECRET_KEY;
  const production = keyRequired();
  if (cached && cached.raw === raw && cached.production === production) return cached.key;
  const key = crypto.subtle.importKey("raw", secretKeyBytes(process.env, production), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  cached = { raw, production, key };
  return key;
}
