import { expect, test } from "vitest";
import { sessionUser } from "../../src/server/auth/session";
import { getSnapshot } from "../../src/server/fns/snapshot";
import { person } from "../helpers/people";
import { asUser, callServerFn, useTempDataDir } from "../helpers/server";

useTempDataDir();

test("a server function refuses a request with no session as 401", async () => {
  await expect(callServerFn(getSnapshot)).rejects.toMatchObject({ status: 401, message: "Sign in to continue" });
});

test("a forged or stale cookie is no session", async () => {
  const ann = await person("Ann");
  const [name, value] = ann.cookie.split("=");
  await expect(callServerFn(getSnapshot, undefined, { cookie: `${name}=${value!.slice(0, -4)}AAAA` })).rejects.toMatchObject({ status: 401 });
});

test("requireUser returns the signed-in person, and their wallets follow", async () => {
  const ann = await person("Ann", { isAdmin: true, walletName: "Home" });
  expect(await sessionUser(new Headers({ cookie: ann.cookie }))).toEqual({ id: ann.id, name: "Ann", isAdmin: true });
  const { wallets } = await asUser(ann.cookie)(getSnapshot);
  expect(wallets).toEqual([
    { id: ann.walletId, name: "Home", role: "owner", createdAt: expect.any(String), members: [{ userId: ann.id, name: "Ann", role: "owner" }] },
  ]);
});

test("sessions last 30 days", async () => {
  const { getAuth } = await import("../../src/server/auth/auth");
  const ctx = await getAuth().$context;
  expect(ctx.sessionConfig.expiresIn).toBe(30 * 24 * 60 * 60);
});
