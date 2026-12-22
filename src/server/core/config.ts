// The environment Tally reads at runtime: where it is served from;
// TALLY_SECRET_KEY, which both encryption at rest and login's cookie signing
// derive from; and TALLY_TRUSTED_PROXY, the reverse proxy whose
// X-Forwarded-For is believed. This module is the only reader of all three.
import { createHmac } from "node:crypto";
import type { BlockList } from "node:net";
import { trustedProxy } from "../auth/clientIp";

type Env = Record<string, string | undefined>;

/** Where dev and tests are served when TALLY_PUBLIC_URL is unset. */
export const DEV_PUBLIC_URL = "http://localhost:9977";

/**
 * Fixed key for dev and tests only (docs/spec.md §7.4): base64 of
 * "tally-dev-key-not-for-production". Never valid in production:
 * `secretKeyBytes` refuses to fall back to it there.
 */
export const DEV_SECRET_KEY = "dGFsbHktZGV2LWtleS1ub3QtZm9yLXByb2R1Y3Rpb24=";

/** True in the built server. Vite fixes this at build time; dev and vitest see false. */
export const isProduction: boolean = import.meta.env.PROD;

/**
 * True while `bun run build` boots the built server to prerender the shell.
 * Start sets the variable in the build process before it starts the preview
 * server, so boot-time checks and the setup link skip that run: the build has
 * no deployment's environment and must not mint a setup token into a database.
 */
export function isPrerendering(env: Env = process.env): boolean {
  return env.TSS_PRERENDERING === "true";
}

/**
 * The public origin: what browsers see in the address bar, the only origin
 * state-changing requests may come from, and the passkey relying party
 * (docs/spec.md §7.5). Required in production; dev and tests default to
 * http://localhost:9977. Any path on the variable is dropped.
 */
export function publicUrl(env: Env = process.env, production: boolean = isProduction): URL {
  const raw = env.TALLY_PUBLIC_URL?.trim();
  if (!raw) {
    if (production) throw new Error("TALLY_PUBLIC_URL is not set. Set it to the address people open Tally at, such as https://tally.example.com.");
    return new URL(DEV_PUBLIC_URL);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`TALLY_PUBLIC_URL is not a URL: set it to an origin such as https://tally.example.com.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("TALLY_PUBLIC_URL must start with https:// (or http:// for localhost).");
  return new URL(url.origin);
}

const HOW_TO_MAKE_ONE = "Make one with `openssl rand -base64 32` and set it as TALLY_SECRET_KEY.";
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** TALLY_SECRET_KEY is missing in production, or malformed anywhere. The message says how to fix it and never echoes the key. */
export class KeyConfigError extends Error {
  override readonly name = "KeyConfigError";
}

/**
 * Whether the key must be set. The built server knows it is production from
 * Vite (`isProduction`); code run outside Vite, which has no build-time flag,
 * falls back to NODE_ENV. Either one is enough, so a missing key fails closed.
 */
export function keyRequired(env: Env = process.env): boolean {
  return isProduction || env.NODE_ENV === "production";
}

let warnedDevKey = false;

/**
 * The one reader of TALLY_SECRET_KEY: its 32 bytes, checked. Encryption at
 * rest (src/server/crypto/) and login's signing secret both come from here.
 * - Set but not base64 of exactly 32 bytes: throws, in every environment, so
 *   a typo never quietly falls back to the dev key.
 * - Unset or blank where the key is required: throws.
 * - Unset or blank in dev and tests: the fixed dev key, with one warning per process.
 * - The dev key itself, where the key is required: throws.
 * Surrounding whitespace, as from a pasted `openssl` line, is ignored.
 */
export function secretKeyBytes(env: Env = process.env, production: boolean = keyRequired(env)): Uint8Array<ArrayBuffer> {
  const raw = env.TALLY_SECRET_KEY?.trim() ?? "";
  if (raw === "") {
    if (production) throw new KeyConfigError(`TALLY_SECRET_KEY is not set, and production refuses to start without it. ${HOW_TO_MAKE_ONE}`);
    if (!warnedDevKey) {
      warnedDevKey = true;
      console.warn("TALLY_SECRET_KEY is not set: using the fixed dev key. Never use this outside dev and tests.");
    }
    return new Uint8Array(Buffer.from(DEV_SECRET_KEY, "base64"));
  }
  const bytes = raw.length % 4 === 0 && BASE64.test(raw) ? new Uint8Array(Buffer.from(raw, "base64")) : null;
  if (bytes?.length !== 32) throw new KeyConfigError(`TALLY_SECRET_KEY must be base64 of exactly 32 bytes. ${HOW_TO_MAKE_ONE}`);
  // The dev key is in this file, so it is public: production refuses it even when set on purpose.
  if (production && Buffer.from(bytes).equals(Buffer.from(DEV_SECRET_KEY, "base64"))) {
    throw new KeyConfigError(`TALLY_SECRET_KEY is the published dev key, and production refuses it. ${HOW_TO_MAKE_ONE}`);
  }
  return bytes;
}

/** `secretKeyBytes`, as base64. */
export function secretKey(env: Env = process.env, production: boolean = keyRequired(env)): string {
  return Buffer.from(secretKeyBytes(env, production)).toString("base64");
}

/**
 * The secret Better Auth signs cookies with, derived from TALLY_SECRET_KEY so
 * an operator keeps one key. A one-way derivation: the signing secret never
 * reveals the data key.
 */
export function authSecret(env: Env = process.env, production: boolean = keyRequired(env)): string {
  return createHmac("sha256", secretKeyBytes(env, production)).update("tally/better-auth/v1").digest("base64");
}

let proxyCache: { raw: string | undefined; list: BlockList | null } | undefined;

/**
 * The reverse proxy allowed to say who the client is (src/server/auth/clientIp.ts):
 * TALLY_TRUSTED_PROXY, IP addresses or CIDR ranges, comma-separated. Unset, nobody is, and
 * the socket's peer is the client. Throws on a malformed value.
 */
export function trustedProxyOf(env: Env = process.env): BlockList | null {
  const raw = env.TALLY_TRUSTED_PROXY;
  if (proxyCache === undefined || proxyCache.raw !== raw) proxyCache = { raw, list: trustedProxy(raw) };
  return proxyCache.list;
}

/** Check, before the first request, that production has what it needs. Throws with a fix-it message. */
export function assertConfigured(env: Env = process.env, production: boolean = isProduction): void {
  publicUrl(env, production);
  secretKeyBytes(env, production || keyRequired(env));
  trustedProxy(env.TALLY_TRUSTED_PROXY);
}
