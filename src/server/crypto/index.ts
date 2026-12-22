// Encryption at rest for card numbers, PINs and photo bytes (docs/spec.md §7.4).
export type { DecryptFailure } from "./cipher";
export { DecryptError, decryptBytes, decryptString, encryptBytes, encryptString } from "./cipher";
export { assertKeyConfigured, KeyConfigError } from "./key";
