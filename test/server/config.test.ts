import { expect, test } from "vitest";
import {
  assertConfigured,
  authSecret,
  DEV_PUBLIC_URL,
  DEV_SECRET_KEY,
  isPrerendering,
  KeyConfigError,
  keyRequired,
  publicUrl,
  secretKey,
} from "../../src/server/core/config";

const KEY = Buffer.alloc(32, 7).toString("base64");

test("TALLY_PUBLIC_URL: required in production, defaulted in dev, reduced to its origin", () => {
  expect(() => publicUrl({}, true)).toThrow(/TALLY_PUBLIC_URL is not set/);
  expect(publicUrl({}, false).href).toBe(`${DEV_PUBLIC_URL}/`);
  expect(publicUrl({ TALLY_PUBLIC_URL: "https://tally.example.com/some/path" }, true).origin).toBe("https://tally.example.com");
  expect(() => publicUrl({ TALLY_PUBLIC_URL: "tally.example.com" }, true)).toThrow(/not a URL/);
  expect(() => publicUrl({ TALLY_PUBLIC_URL: "ftp://tally.example.com" }, true)).toThrow(/https/);
});

test("TALLY_SECRET_KEY: required in production, 32 bytes, with how to make one", () => {
  expect(() => secretKey({}, true)).toThrow(/openssl rand -base64 32/);
  expect(() => secretKey({ TALLY_SECRET_KEY: "c2hvcnQ=" }, true)).toThrow(/32 bytes/);
  expect(secretKey({ TALLY_SECRET_KEY: KEY }, true)).toBe(KEY);
  expect(Buffer.from(secretKey({}, false), "base64")).toHaveLength(32);
});

test("a malformed TALLY_SECRET_KEY is refused outside production too, never falling back to the dev key", () => {
  for (const bad of ["c2hvcnQ=", "not base64!", Buffer.alloc(33).toString("base64")]) {
    expect(() => secretKey({ TALLY_SECRET_KEY: bad }, false)).toThrow(KeyConfigError);
    expect(() => authSecret({ TALLY_SECRET_KEY: bad }, false)).toThrow(/openssl rand -base64 32/);
  }
});

test("NODE_ENV=production requires the key even where the build flag is off", () => {
  expect(keyRequired({ NODE_ENV: "production" })).toBe(true);
  expect(() => secretKey({ NODE_ENV: "production" })).toThrow(/openssl rand -base64 32/);
  expect(() => assertConfigured({ NODE_ENV: "production" }, false)).toThrow(KeyConfigError);
});

test("the auth secret is derived from the key, and is not the key", () => {
  const secret = authSecret({ TALLY_SECRET_KEY: KEY }, true);
  expect(secret).not.toContain(KEY);
  expect(secret).toBe(authSecret({ TALLY_SECRET_KEY: KEY }, true));
  expect(secret).not.toBe(authSecret({ TALLY_SECRET_KEY: Buffer.alloc(32, 8).toString("base64") }, true));
});

test("production refuses to start unconfigured; the build's prerender boot is told apart", () => {
  expect(() => assertConfigured({}, true)).toThrow();
  expect(() => assertConfigured({ TALLY_PUBLIC_URL: "https://t.example", TALLY_SECRET_KEY: KEY }, true)).not.toThrow();
  expect(isPrerendering({ TSS_PRERENDERING: "true" })).toBe(true);
  expect(isPrerendering({})).toBe(false);
});

test("production refuses the published dev key, even set on purpose; dev accepts it", () => {
  expect(() => secretKey({ TALLY_SECRET_KEY: DEV_SECRET_KEY }, true)).toThrow(/published dev key/);
  expect(() => assertConfigured({ TALLY_PUBLIC_URL: "https://t.example", TALLY_SECRET_KEY: DEV_SECRET_KEY }, true)).toThrow(KeyConfigError);
  expect(secretKey({ TALLY_SECRET_KEY: DEV_SECRET_KEY }, false)).toBe(DEV_SECRET_KEY);
});

test("a malformed TALLY_TRUSTED_PROXY fails the start check", () => {
  expect(() => assertConfigured({ TALLY_PUBLIC_URL: "https://t.example", TALLY_SECRET_KEY: KEY, TALLY_TRUSTED_PROXY: "caddy" }, true)).toThrow(
    /TALLY_TRUSTED_PROXY/
  );
  expect(() => assertConfigured({ TALLY_PUBLIC_URL: "https://t.example", TALLY_SECRET_KEY: KEY, TALLY_TRUSTED_PROXY: "172.30.77.2" }, true)).not.toThrow();
});
