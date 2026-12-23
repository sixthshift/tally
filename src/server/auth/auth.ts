// The Better Auth instance (docs/spec.md §7.1): passkeys only, accounts only
// through a link, sessions and rate limits in SQLite on the app's handle.
// Mounted at /api/auth/* by src/routes/api/auth.ts, which also refuses every
// endpoint Tally does not use. Better Auth never migrates anything:
// src/db/migrations/001_auth.sql builds its tables.
import type { Database } from "bun:sqlite";
import { getAuthenticatorName, passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { z } from "zod";
import { orm } from "../../db/connection/client";
import { authRepository } from "../../db/models/auth/repo";
import { authSchema } from "../../db/models/auth/schema";
import { DEAD_LINK, REDEEM_HEADER } from "../../domain/auth";
import { Name } from "../../domain/wallet";
import { authSecret, isProduction, publicUrl } from "../core/config";
import { getDb } from "../core/db";
import { CLIENT_IP_HEADER } from "./clientIp";
import { redemption } from "./redeem";

const DAY_S = 24 * 60 * 60;

/** Sessions end after 30 days without use (§7.1): each day of use pushes the end back. */
export const SESSION_EXPIRES_IN_S = 30 * DAY_S;

export type AuthOptions = { origin: URL; secret: string; production: boolean };

export function createAuth(db: Database, { origin, secret, production }: AuthOptions) {
  const links = redemption(db);
  const tokenOf = (headers: Headers | undefined) => headers?.get(REDEEM_HEADER) ?? "";

  return betterAuth({
    appName: "Tally",
    baseURL: origin.origin,
    basePath: "/api/auth",
    secret,
    trustedOrigins: [origin.origin],
    database: drizzleAdapter(orm(db), { provider: "sqlite", schema: authSchema }),
    emailAndPassword: { enabled: false },
    user: { additionalFields: { isAdmin: { type: "boolean", required: false, defaultValue: false, input: false } } },
    session: { expiresIn: SESSION_EXPIRES_IN_S, updateAge: DAY_S },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 120,
      // The ceremonies, and with them every link redemption, get a tighter budget than session reads.
      customRules: {
        "/passkey/generate-register-options": { window: 60, max: 10 },
        "/passkey/verify-registration": { window: 60, max: 10 },
        "/passkey/generate-authenticate-options": { window: 60, max: 20 },
        "/passkey/verify-authentication": { window: 60, max: 10 },
      },
    },
    advanced: {
      // HttpOnly and SameSite=Lax are Better Auth's defaults; Secure is forced in production and on https.
      useSecureCookies: production || origin.protocol === "https:",
      database: { generateId: "uuid" },
      // The limiter keys on the client's address, which src/routes/api/auth.ts
      // works out from the socket and TALLY_TRUSTED_PROXY (../auth/clientIp.ts)
      // and hands over in this one header. X-Forwarded-For itself is never
      // read here, so a client can't choose its own bucket.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    telemetry: { enabled: false },
    plugins: [
      {
        id: "end-session",
        endpoints: {
          // Signing out names the session to end, because by the time the server
          // hears of it the shared cookie may hold a newer one. Needs no session:
          // the id is only ever told to the phone it belongs to. Ending one
          // that has already gone is a success.
          endSession: createAuthEndpoint("/end-session", { method: "POST", body: z.object({ sessionId: z.string().min(1).max(100) }) }, async (ctx) => {
            authRepository(db).endSession(ctx.body.sessionId);
            return ctx.json({ success: true });
          }),
        },
      },
      passkey({
        rpID: origin.hostname,
        rpName: "Tally",
        origin: origin.origin,
        // Sign-in has no username to start from, so every passkey must be discoverable.
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        registration: {
          // Registration is how an account is born, so it cannot need a
          // session. It needs a live link instead: `resolveUser` checks the
          // token before a challenge is issued, and `afterVerification` uses it
          // up, creating the account in the same transaction (./redeem.ts).
          requireSession: false,
          resolveUser: ({ ctx, context }) => {
            const target = links.check(tokenOf(ctx.headers));
            if (!target) throw new APIError("NOT_FOUND", { message: DEAD_LINK });
            if (target.kind === "device") return { id: target.userId, name: target.userName };
            const name = Name.safeParse(context ?? "");
            if (!name.success) throw new APIError("BAD_REQUEST", { message: name.error.issues[0]?.message ?? "Enter a name" });
            return { id: crypto.randomUUID(), name: name.data };
          },
          afterVerification: ({ ctx, user, verification }) => {
            const userId = links.register(tokenOf(ctx.headers), { id: user.id, name: user.name });
            if (!userId) throw new APIError("NOT_FOUND", { message: DEAD_LINK });
            return { userId, name: getAuthenticatorName(verification.registrationInfo?.aaguid) ?? "Passkey" };
          },
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const instances = new WeakMap<Database, Auth>();

/** The instance over the application database, built on first use (tests swap DATA_DIR between cases). */
export function getAuth(): Auth {
  const db = getDb();
  let auth = instances.get(db);
  if (!auth) {
    auth = createAuth(db, { origin: publicUrl(), secret: authSecret(), production: isProduction });
    instances.set(db, auth);
  }
  return auth;
}
