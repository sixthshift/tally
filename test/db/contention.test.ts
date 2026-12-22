// A second process writes to the database while the server runs (src/cli/).
// The server's own writes must wait their turn, not fail.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vitest";
import authRepo from "../../src/db/models/auth/repo";
import inviteRepo from "../../src/db/models/invite/repo";
import { redemption } from "../../src/server/auth/redeem";
import { hashToken, newToken } from "../../src/server/auth/tokens";
import { getDb } from "../../src/server/core/db";
import { useTempDataDir } from "../helpers/server";
import { addCard, household, newEntry, post } from "../server/cards/fixtures";

const data = useTempDataDir();

/** Hold the write lock from another process for `ms`; resolves once it is held. */
async function lockFor(ms: number): Promise<{ released: Promise<unknown> }> {
  const script = `
    const { Database } = require("bun:sqlite");
    const db = new Database(process.argv[1]);
    db.exec("BEGIN IMMEDIATE");
    console.log("held");
    setTimeout(() => { db.exec("ROLLBACK"); db.close(); }, ${ms});`;
  const child = spawn(process.execPath, ["-e", script, join(data.dir, "tally.db")], { stdio: ["ignore", "pipe", "inherit"] });
  const released = new Promise((done) => child.on("close", done));
  await new Promise((done) => child.stdout.once("data", done));
  return { released };
}

test("a spend, a rate-limit hit and a join each wait for another process's write", async () => {
  const { ann, eve } = await household();
  const card = await addCard(ann);
  const spend = newEntry(card.id);

  let lock = await lockFor(400);
  expect(await post(ann.cookie, [spend])).toEqual({ accepted: [spend.id], rejected: [] });
  await lock.released;

  const rule = { windowMs: 60_000, max: 10 };
  authRepo.hitRateLimit("tally:test", rule);
  lock = await lockFor(400);
  expect(authRepo.hitRateLimit("tally:test", rule)).toBe(true);
  await lock.released;

  const token = newToken();
  inviteRepo.create({ kind: "wallet", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000), walletId: ann.walletId, createdBy: ann.id });
  lock = await lockFor(400);
  expect(redemption(getDb()).join(token, eve.id)).toEqual({ walletId: ann.walletId });
  await lock.released;
});
