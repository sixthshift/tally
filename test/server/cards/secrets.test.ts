// Secrets at rest and in logs (docs/spec.md §7.4, §7.5): the database row and
// the photo file hold no plaintext number, PIN or image bytes, and a card sent
// through a failing path leaves neither its number nor its PIN in any log line
// or error.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handlePhotoGet, handlePhotoUpload } from "../../../src/server/cards/photos";
import { getDb } from "../../../src/server/core/db";
import { encryptString } from "../../../src/server/crypto";
import { updateCard } from "../../../src/server/fns/cards";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { asUser, useTempDataDir } from "../../helpers/server";
import { addCard, household, jpeg, photoRequest, uploadRequest } from "./fixtures";

const data = useTempDataDir();

// Distinctive, so a match can only be the secret itself.
const NUMBER = "9031557702468135";
const PIN = "7Rq!2049";

test("the card row holds ciphertext, not the number or PIN", async () => {
  const { ann } = await household();
  const card = await addCard(ann, { number: NUMBER, pin: PIN });
  const row = getDb().query("SELECT * FROM card WHERE id = ?").get(card.id) as Record<string, unknown>;
  const text = JSON.stringify(row);
  expect(text).not.toContain(NUMBER);
  expect(text).not.toContain(PIN);
  expect(row.number_enc).toMatch(/^v1:/);
  expect(row.pin_enc).toMatch(/^v1:/);
  expect(row.number_last4).toBe("8135");
  // And the whole database file, WAL included, holds neither.
  getDb().exec("PRAGMA wal_checkpoint(TRUNCATE)");
  for (const file of readdirSync(data.dir).filter((f) => f.startsWith("tally.db"))) {
    const bytes = readFileSync(join(data.dir, file)).toString("latin1");
    expect(bytes).not.toContain(NUMBER);
    expect(bytes).not.toContain(PIN);
  }
});

test("a photo file holds ciphertext, not the image", async () => {
  const { ann } = await household();
  const card = await addCard(ann);
  const marker = "PLAINTEXT-IMAGE-BYTES-0123456789";
  const image = jpeg(marker);
  const response = await handlePhotoUpload(uploadRequest(ann.cookie, card.id, "front", image), card.id);
  const photoId = ((await response.json()) as { photos: { id: string }[] }).photos[0]!.id;
  const stored = readFileSync(join(data.dir, "photos", photoId));
  expect(stored.toString("latin1")).not.toContain(marker);
  expect(stored.subarray(0, 3)).not.toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  // It still comes back as the image.
  expect(new Uint8Array(await (await handlePhotoGet(photoRequest(ann.cookie, photoId), photoId)).arrayBuffer())).toEqual(image);
});

describe("logs", () => {
  /** Everything written to the console during a test, rendered as a log line would be. */
  let lines: string[];

  beforeEach(() => {
    lines = [];
    for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((a) => (typeof a === "string" ? a : inspect(a, { depth: 10 }))).join(" "));
      });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** What a server logs about a failure it could not handle: the error, its stack and cause, as the console renders them. */
  function logLikeTheServer(error: unknown) {
    console.error(error);
    console.error(JSON.stringify(error));
    if (error instanceof Error) console.error(error.message, error.stack, error.cause);
  }

  function expectNoSecrets() {
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(NUMBER);
      expect(line).not.toContain(PIN);
    }
  }

  test("no secret in the logs when updateCard fails inside the database", async () => {
    const { ann } = await household();
    const card = await addCard(ann);
    getDb().exec("CREATE TRIGGER no_updates BEFORE UPDATE ON card BEGIN SELECT RAISE(ABORT, 'forced failure'); END");
    let caught: unknown;
    try {
      await asUser(ann.cookie)(updateCard, { id: card.id, patch: { number: NUMBER, pin: PIN } });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    logLikeTheServer(caught);
    expectNoSecrets();
  });

  test("no secret in the logs when a stored number fails to decrypt", async () => {
    const { ann } = await household();
    const good = await addCard(ann, { number: NUMBER, pin: PIN });
    // A second card whose number was encrypted under another key: decrypting it fails.
    const broken = await addCard(ann, { number: NUMBER, pin: PIN });
    vi.stubEnv("TALLY_SECRET_KEY", Buffer.alloc(32, 9).toString("base64"));
    const foreign = await encryptString(NUMBER);
    vi.unstubAllEnvs();
    getDb().query("UPDATE card SET number_enc = ? WHERE id = ?").run(foreign, broken.id);
    let caught: unknown;
    try {
      await asUser(ann.cookie)(getSnapshot);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ name: "DecryptError" });
    logLikeTheServer(caught);
    expectNoSecrets();
    expect(good.number).toBe(NUMBER);
  });

  test("no secret in the logs when a card is refused by validation", async () => {
    const { ann } = await household();
    let caught: unknown;
    try {
      await addCard(ann, { number: NUMBER, pin: `${PIN}${"x".repeat(20)}` });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    logLikeTheServer(caught);
    expectNoSecrets();
  });
});
