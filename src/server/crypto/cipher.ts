// AES-256-GCM through WebCrypto, with a fresh random 12-byte IV per value (docs/spec.md §7.4).
//
// Strings are stored as `v1:<iv b64>:<ciphertext b64>`. The ciphertext includes
// GCM's 16-byte tag, so any change to it, or to the IV, fails to decrypt.
//
// Bytes (photo files) use a binary header instead of text, to avoid base64's
// third more on disk: [1 byte version = 0x01][12 bytes IV][ciphertext + tag].

import { encryptionKey } from "./key";

const IV_BYTES = 12;
const TAG_BYTES = 16;
const STRING_VERSION = "v1";
const BYTES_VERSION = 0x01;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export type DecryptFailure =
  /** Not in the stored shape: wrong number of parts, bad base64, or too short. */
  | "malformed"
  /** A version this code doesn't know. */
  | "unknown_version"
  /** The tag didn't verify: the value was changed, or it was encrypted under another key. */
  | "auth_failed";

const MESSAGES: Record<DecryptFailure, string> = {
  malformed: "Encrypted value is malformed",
  unknown_version: "Encrypted value has an unknown version",
  auth_failed: "Encrypted value failed authentication (tampered, or a different key)",
};

/** Decryption failed. The message names the failure only: never the plaintext, the ciphertext or the key. */
export class DecryptError extends Error {
  override readonly name = "DecryptError";
  constructor(readonly reason: DecryptFailure) {
    super(MESSAGES[reason]);
  }
}

async function seal(plaintext: Uint8Array<ArrayBuffer>): Promise<{ iv: Uint8Array<ArrayBuffer>; ciphertext: Uint8Array<ArrayBuffer> }> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  return { iv, ciphertext };
}

async function open(iv: Uint8Array<ArrayBuffer>, ciphertext: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (iv.length !== IV_BYTES || ciphertext.length < TAG_BYTES) throw new DecryptError("malformed");
  const key = await encryptionKey();
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext));
  } catch {
    // WebCrypto's own error is deliberately dropped: ours says all there is to say.
    throw new DecryptError("auth_failed");
  }
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  if (text.length % 4 !== 0 || !BASE64.test(text)) throw new DecryptError("malformed");
  return new Uint8Array(Buffer.from(text, "base64"));
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

export async function encryptString(plaintext: string): Promise<string> {
  const { iv, ciphertext } = await seal(new TextEncoder().encode(plaintext));
  return `${STRING_VERSION}:${toBase64(iv)}:${toBase64(ciphertext)}`;
}

export async function decryptString(stored: string): Promise<string> {
  const parts = stored.split(":");
  if (parts.length !== 3) throw new DecryptError("malformed");
  const [version, iv, ciphertext] = parts as [string, string, string];
  if (version !== STRING_VERSION) throw new DecryptError("unknown_version");
  const plaintext = await open(fromBase64(iv), fromBase64(ciphertext));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  } catch {
    throw new DecryptError("malformed");
  }
}

export async function encryptBytes(plaintext: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const { iv, ciphertext } = await seal(new Uint8Array(plaintext));
  const out = new Uint8Array(1 + IV_BYTES + ciphertext.length);
  out[0] = BYTES_VERSION;
  out.set(iv, 1);
  out.set(ciphertext, 1 + IV_BYTES);
  return out;
}

export async function decryptBytes(stored: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  if (stored.length < 1 + IV_BYTES + TAG_BYTES) throw new DecryptError("malformed");
  if (stored[0] !== BYTES_VERSION) throw new DecryptError("unknown_version");
  return open(stored.slice(1, 1 + IV_BYTES), stored.slice(1 + IV_BYTES));
}
