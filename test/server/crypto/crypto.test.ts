import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

type Crypto = typeof import("../../../src/server/crypto");

const KEY_A = Buffer.alloc(32, 1).toString("base64");
const KEY_B = Buffer.alloc(32, 2).toString("base64");

/** A fresh copy of the module, so its one-time warning and cached key start over. */
async function load(): Promise<Crypto> {
  vi.resetModules();
  return import("../../../src/server/crypto");
}

beforeEach(() => {
  vi.stubEnv("TALLY_SECRET_KEY", KEY_A);
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("strings", () => {
  test("round trip, including empty, unicode and long values", async () => {
    const { encryptString, decryptString } = await load();
    for (const plaintext of ["", "6280 0012 3456 7890", "0420", "Café ☕ — 生日快乐 🎁", "x".repeat(100_000)]) {
      expect(await decryptString(await encryptString(plaintext))).toBe(plaintext);
    }
  });

  test("stored as v1:<iv b64>:<ciphertext b64>, with a 12-byte IV", async () => {
    const { encryptString } = await load();
    const stored = await encryptString("6280001234567890");
    const [version, iv, ciphertext, ...rest] = stored.split(":");
    expect(version).toBe("v1");
    expect(rest).toEqual([]);
    expect(Buffer.from(iv!, "base64")).toHaveLength(12);
    // 16 bytes of plaintext plus GCM's 16-byte tag.
    expect(Buffer.from(ciphertext!, "base64")).toHaveLength(32);
  });

  test("a fresh IV each time: the same plaintext gives different ciphertext", async () => {
    const { encryptString } = await load();
    const values = await Promise.all(Array.from({ length: 50 }, () => encryptString("same")));
    expect(new Set(values).size).toBe(50);
    expect(new Set(values.map((value) => value.split(":")[1])).size).toBe(50);
  });
});

describe("bytes", () => {
  test("round trip, including empty and 1 MB", async () => {
    const { encryptBytes, decryptBytes } = await load();
    const big = new Uint8Array(1024 * 1024);
    for (let offset = 0; offset < big.length; offset += 65_536) crypto.getRandomValues(big.subarray(offset, offset + 65_536));
    for (const plaintext of [new Uint8Array(0), new Uint8Array([0, 255, 7]), big]) {
      // Not `toEqual`: it takes seconds over a million numbers.
      expect(Buffer.compare(await decryptBytes(await encryptBytes(plaintext)), plaintext)).toBe(0);
    }
  });

  test("a header of version 1 and a 12-byte IV, then ciphertext and tag", async () => {
    const { encryptBytes } = await load();
    const stored = await encryptBytes(new Uint8Array(10));
    expect(stored[0]).toBe(1);
    expect(stored).toHaveLength(1 + 12 + 10 + 16);
  });

  test("works on a view into a larger buffer", async () => {
    const { encryptBytes, decryptBytes } = await load();
    const backing = new Uint8Array([9, 9, 1, 2, 3, 9, 9]);
    expect(await decryptBytes(await encryptBytes(backing.subarray(2, 5)))).toEqual(new Uint8Array([1, 2, 3]));
  });

  test("a fresh IV each time", async () => {
    const { encryptBytes } = await load();
    const a = await encryptBytes(new Uint8Array([1, 2, 3]));
    const b = await encryptBytes(new Uint8Array([1, 2, 3]));
    expect(a.slice(1, 13)).not.toEqual(b.slice(1, 13));
    expect(a).not.toEqual(b);
  });
});

describe("tamper detection", () => {
  test("changing any byte of a stored string fails with DecryptError", async () => {
    const { encryptString, decryptString, DecryptError } = await load();
    const stored = await encryptString("6280001234567890");
    const [version, iv, ciphertext] = stored.split(":") as [string, string, string];
    const flip = (b64: string, index: number) => {
      const bytes = Buffer.from(b64, "base64");
      bytes[index]! ^= 0x01;
      return bytes.toString("base64");
    };
    const ctLength = Buffer.from(ciphertext, "base64").length;
    for (let i = 0; i < 12; i++) {
      await expect(decryptString(`${version}:${flip(iv, i)}:${ciphertext}`)).rejects.toBeInstanceOf(DecryptError);
    }
    for (let i = 0; i < ctLength; i++) {
      await expect(decryptString(`${version}:${iv}:${flip(ciphertext, i)}`)).rejects.toMatchObject({ name: "DecryptError", reason: "auth_failed" });
    }
  });

  test("changing any byte of stored bytes fails with DecryptError", async () => {
    const { encryptBytes, decryptBytes, DecryptError } = await load();
    const stored = await encryptBytes(new TextEncoder().encode("front of the card"));
    for (let i = 0; i < stored.length; i++) {
      const changed = stored.slice();
      changed[i]! ^= 0x01;
      await expect(decryptBytes(changed)).rejects.toBeInstanceOf(DecryptError);
    }
  });

  test("a truncated value fails", async () => {
    const { encryptString, decryptString, encryptBytes, decryptBytes } = await load();
    const stored = await encryptString("secret");
    await expect(decryptString(stored.slice(0, -4))).rejects.toMatchObject({ name: "DecryptError" });
    const bytes = await encryptBytes(new Uint8Array(20));
    await expect(decryptBytes(bytes.slice(0, -1))).rejects.toMatchObject({ name: "DecryptError", reason: "auth_failed" });
    await expect(decryptBytes(bytes.slice(0, 20))).rejects.toMatchObject({ name: "DecryptError", reason: "malformed" });
  });

  test("a value made under another key fails", async () => {
    const a = await load();
    const stored = await a.encryptString("6280001234567890");
    const bytes = await a.encryptBytes(new Uint8Array([1, 2, 3]));
    vi.stubEnv("TALLY_SECRET_KEY", KEY_B);
    const b = await load();
    await expect(b.decryptString(stored)).rejects.toMatchObject({ name: "DecryptError", reason: "auth_failed" });
    await expect(b.decryptBytes(bytes)).rejects.toMatchObject({ name: "DecryptError", reason: "auth_failed" });
  });

  test("an unknown version fails", async () => {
    const { encryptString, decryptString, encryptBytes, decryptBytes } = await load();
    const stored = await encryptString("secret");
    await expect(decryptString(stored.replace(/^v1:/, "v2:"))).rejects.toMatchObject({ name: "DecryptError", reason: "unknown_version" });
    const bytes = await encryptBytes(new Uint8Array(4));
    bytes[0] = 2;
    await expect(decryptBytes(bytes)).rejects.toMatchObject({ name: "DecryptError", reason: "unknown_version" });
  });

  test("malformed strings fail", async () => {
    const { decryptString } = await load();
    for (const stored of [
      "",
      "plain text",
      "v1:abc",
      "v1:a:b:c",
      "v1:!!!!:AAAA",
      `v1:${Buffer.alloc(8).toString("base64")}:${Buffer.alloc(32).toString("base64")}`,
    ]) {
      await expect(decryptString(stored)).rejects.toMatchObject({ name: "DecryptError", reason: "malformed" });
    }
  });

  test("error messages never contain the plaintext or the ciphertext", async () => {
    const plaintext = "6280001234567890";
    const a = await load();
    const stored = await a.encryptString(plaintext);
    const [, iv, ciphertext] = stored.split(":") as [string, string, string];
    vi.stubEnv("TALLY_SECRET_KEY", KEY_B);
    const b = await load();

    const errors: Error[] = [];
    for (const attempt of [stored, stored.replace(/^v1:/, "v9:"), `v1:${iv}:${ciphertext.slice(0, -4)}`, `${stored}:extra`]) {
      try {
        await b.decryptString(attempt);
      } catch (error) {
        errors.push(error as Error);
      }
    }
    expect(errors).toHaveLength(4);
    for (const error of errors) {
      const text = `${error.message} ${String(error)} ${JSON.stringify(error)} ${error.stack ?? ""}`;
      expect(text).not.toContain(plaintext);
      expect(text).not.toContain(ciphertext);
      expect(text).not.toContain(iv);
      expect(text).not.toContain(KEY_A);
      expect(text).not.toContain(KEY_B);
      expect(error.cause).toBeUndefined();
    }
  });
});

describe("the key", () => {
  test("a key that isn't base64 of exactly 32 bytes is refused, in any environment", async () => {
    for (const env of ["test", "development", "production"]) {
      for (const bad of [Buffer.alloc(16).toString("base64"), Buffer.alloc(33).toString("base64"), "not base64 at all!", "AAAA"]) {
        vi.stubEnv("NODE_ENV", env);
        vi.stubEnv("TALLY_SECRET_KEY", bad);
        const { assertKeyConfigured, encryptString } = await load();
        expect(assertKeyConfigured).toThrow(/openssl rand -base64 32/);
        await expect(encryptString("x")).rejects.toThrow(/exactly 32 bytes/);
      }
    }
  });

  test("the refusal never echoes the key", async () => {
    const bad = Buffer.alloc(31, 7).toString("base64");
    vi.stubEnv("TALLY_SECRET_KEY", bad);
    const { assertKeyConfigured } = await load();
    expect(assertKeyConfigured).toThrow(expect.objectContaining({ message: expect.not.stringContaining(bad) }));
  });

  test("whitespace around the key, as from a copied openssl line, is ignored", async () => {
    vi.stubEnv("TALLY_SECRET_KEY", ` ${KEY_A}\n`);
    const padded = await load();
    expect(padded.assertKeyConfigured).not.toThrow();
    const stored = await padded.encryptString("same key");
    vi.stubEnv("TALLY_SECRET_KEY", KEY_A);
    const plain = await load();
    expect(await plain.decryptString(stored)).toBe("same key");
  });

  test("production with no key refuses, and says how to make one", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const missing of [undefined, "", "   "]) {
      vi.stubEnv("TALLY_SECRET_KEY", missing);
      const { assertKeyConfigured, encryptString, KeyConfigError } = await load();
      expect(assertKeyConfigured).toThrow(KeyConfigError);
      expect(assertKeyConfigured).toThrow(/openssl rand -base64 32/);
      await expect(encryptString("x")).rejects.toBeInstanceOf(KeyConfigError);
    }
  });

  test("production with a good key works", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { assertKeyConfigured, encryptString, decryptString } = await load();
    expect(assertKeyConfigured).not.toThrow();
    expect(await decryptString(await encryptString("ok"))).toBe("ok");
  });

  test("outside production, no key falls back to the dev key and warns once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("TALLY_SECRET_KEY", undefined);
    const { assertKeyConfigured, encryptString, decryptString } = await load();
    expect(assertKeyConfigured).not.toThrow();
    expect(await decryptString(await encryptString("dev"))).toBe("dev");
    await encryptString("again");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/dev key/);
  });

  test("the dev key is fixed: a value made in one process decrypts in the next", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("TALLY_SECRET_KEY", undefined);
    const first = await load();
    const stored = await first.encryptString("persisted in dev");
    const second = await load();
    expect(await second.decryptString(stored)).toBe("persisted in dev");
  });

  test("the dev key is not the configured key", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("TALLY_SECRET_KEY", undefined);
    const dev = await load();
    const stored = await dev.encryptString("dev only");
    vi.stubEnv("TALLY_SECRET_KEY", KEY_A);
    const real = await load();
    await expect(real.decryptString(stored)).rejects.toMatchObject({ name: "DecryptError" });
  });
});
