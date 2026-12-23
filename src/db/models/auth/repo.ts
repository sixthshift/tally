import type { Database } from "bun:sqlite";
import { and, asc, count, eq, ne } from "drizzle-orm";
import { lazy } from "../../../lib/lazy";
import { getDb } from "../../../server/core/db";
import { orm } from "../../connection/client";
import { inviteRepository } from "../invite/repo";
import { passkey, rateLimit, session, user } from "./schema";

/** A person, as Tally sees one: the Better Auth row without its email placeholder. */
export type AppUser = { id: string; name: string; isAdmin: boolean; createdAt: string };

/** What a stored passkey contributes to verifying an assertion. */
export type StoredPasskey = {
  id: string;
  /** What the person calls it, or null when it was never named. */
  name: string | null;
  createdAt: string | null;
  credentialId: string;
  /** The COSE public key, base64 as Better Auth's passkey plugin stores it. */
  publicKey: string;
  counter: number;
  transports: string[];
};

/** A fixed-window limit: at most `max` hits per `windowMs`, counted from the last hit, as Better Auth's own limiter does. */
export type RateRule = { windowMs: number; max: number };

/** The placeholder Better Auth's required, unique email column gets for a passkey-only account. */
export function placeholderEmail(userId: string): string {
  return `${userId}@users.tally.invalid`;
}

const appUser = { id: user.id, name: user.name, isAdmin: user.isAdmin, createdAt: user.createdAt };

function toAppUser(row: { id: string; name: string; isAdmin: boolean; createdAt: Date }): AppUser {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function authRepository(db: Database) {
  const dz = orm(db);

  function getUser(id: string): AppUser | null {
    const row = dz.select(appUser).from(user).where(eq(user.id, id)).get();
    return row ? toAppUser(row) : null;
  }

  /** End every session of `userId`'s but `keepSessionId`, and their device links with them: one made on a lost phone is a way back in. */
  const endOtherSessions = db.transaction((userId: string, keepSessionId: string): void => {
    dz.delete(session)
      .where(and(eq(session.userId, userId), ne(session.id, keepSessionId)))
      .run();
    inviteRepository(db).expireDeviceLinksOf(userId);
  });

  return {
    endOtherSessions,
    /** End one session, if it is still there. */
    endSession(id: string): void {
      dz.delete(session).where(eq(session.id, id)).run();
    },
    countUsers(): number {
      return dz.select({ n: count() }).from(user).get()?.n ?? 0;
    },
    getUser,
    /** Every person on the instance, by name. For the admin's People list. */
    listUsers(): AppUser[] {
      return dz.select(appUser).from(user).orderBy(asc(user.name)).all().map(toAppUser);
    },

    /** Insert a person. Accounts are only ever made here, by a redeemed setup or invite link. */
    createUser(input: { id: string; name: string; isAdmin?: boolean }, now: Date = new Date()): AppUser {
      dz.insert(user)
        .values({
          id: input.id,
          name: input.name,
          email: placeholderEmail(input.id),
          emailVerified: false,
          isAdmin: input.isAdmin ?? false,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      return getUser(input.id)!;
    },

    passkeysOf(userId: string): StoredPasskey[] {
      return dz
        .select({
          id: passkey.id,
          name: passkey.name,
          createdAt: passkey.createdAt,
          credentialId: passkey.credentialID,
          publicKey: passkey.publicKey,
          counter: passkey.counter,
          transports: passkey.transports,
        })
        .from(passkey)
        .where(eq(passkey.userId, userId))
        .orderBy(asc(passkey.createdAt))
        .all()
        .map((row) => ({
          ...row,
          createdAt: row.createdAt ? row.createdAt.toISOString() : null,
          transports: row.transports ? row.transports.split(",").filter(Boolean) : [],
        }));
    },

    /** Rename one of `userId`'s passkeys. False when it is not theirs. */
    renamePasskey(userId: string, id: string, name: string): boolean {
      return (
        dz
          .update(passkey)
          .set({ name })
          .where(and(eq(passkey.id, id), eq(passkey.userId, userId)))
          .returning({ id: passkey.id })
          .all().length > 0
      );
    },

    /** Delete one of `userId`'s passkeys and end their other sessions and device links, together. False, with nothing changed, when it is not theirs. */
    deletePasskey(userId: string, id: string, keepSessionId: string): boolean {
      return db.transaction(() => {
        const deleted = dz
          .delete(passkey)
          .where(and(eq(passkey.id, id), eq(passkey.userId, userId)))
          .returning({ id: passkey.id })
          .all();
        if (deleted.length === 0) return false;
        endOtherSessions(userId, keepSessionId);
        return true;
      })();
    },

    /** Change a person's name. The caller validates it. */
    renameUser(id: string, name: string, now: Date = new Date()): void {
      dz.update(user).set({ name, updatedAt: now }).where(eq(user.id, id)).run();
    },

    setPasskeyCounter(id: string, counter: number): void {
      dz.update(passkey).set({ counter }).where(eq(passkey.id, id)).run();
    },

    /**
     * Count a hit against `key` and say whether it is allowed. Shares
     * Better Auth's `rate_limit` table and its semantics (the window restarts
     * after `windowMs` without a hit), so its pruning of quiet rows agrees
     * with ours; keys made here start with "tally:".
     */
    hitRateLimit(key: string, rule: RateRule, now: number = Date.now()): boolean {
      return db
        .transaction(() => {
          const row = dz.select().from(rateLimit).where(eq(rateLimit.key, key)).get();
          if (!row) {
            dz.insert(rateLimit).values({ id: crypto.randomUUID(), key, count: 1, lastRequest: now }).run();
            return true;
          }
          if (now - row.lastRequest >= rule.windowMs) {
            dz.update(rateLimit).set({ count: 1, lastRequest: now }).where(eq(rateLimit.id, row.id)).run();
            return true;
          }
          if (row.count >= rule.max) return false;
          dz.update(rateLimit)
            .set({ count: row.count + 1, lastRequest: now })
            .where(eq(rateLimit.id, row.id))
            .run();
          return true;
        })
        .immediate();
    },
  };
}

export type AuthRepository = ReturnType<typeof authRepository>;

/** The repository over the application database. Tests build their own with `authRepository(db)`. */
export default lazy(getDb, authRepository);
