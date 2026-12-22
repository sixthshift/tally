// /api/dev/signin: off unless TALLY_DEV_LOGIN=1, and then a real session for
// the passkey-free Dev admin. That it is absent from production builds is
// e2e/auth.spec.ts's to prove, since vitest only ever runs the dev side.
import { afterEach, expect, test } from "vitest";
import users from "../../src/db/models/auth/repo";
import { DEV_USER_ID, handleDevSignIn } from "../../src/routes/api/devLogin";
import { hasPasskey } from "../../src/server/auth/passkeyCheck";
import { sessionUser } from "../../src/server/auth/session";
import { useTempDataDir } from "../helpers/server";

useTempDataDir();

afterEach(() => {
  delete process.env.TALLY_DEV_LOGIN;
});

const request = (method: "GET" | "POST") => new Request("http://localhost:9977/api/dev/signin", { method });

test("it is off unless TALLY_DEV_LOGIN=1", async () => {
  for (const value of [undefined, "", "0", "true"]) {
    if (value === undefined) delete process.env.TALLY_DEV_LOGIN;
    else process.env.TALLY_DEV_LOGIN = value;
    expect((await handleDevSignIn(request("GET"))).status, String(value)).toBe(404);
    expect((await handleDevSignIn(request("POST"))).status, String(value)).toBe(404);
  }
  expect(users.getUser(DEV_USER_ID)).toBeNull();
});

test("when on, it signs in as the Dev admin, who has no passkey to check", async () => {
  process.env.TALLY_DEV_LOGIN = "1";
  expect((await handleDevSignIn(request("GET"))).status).toBe(204);

  const response = await handleDevSignIn(request("POST"));
  expect(response.status).toBe(204);
  const setCookie = response.headers.get("set-cookie") ?? "";
  expect(setCookie).toMatch(/HttpOnly/i);
  expect(setCookie).toMatch(/SameSite=Lax/i);

  const cookie = setCookie.split(";")[0]!;
  expect(await sessionUser(new Headers({ cookie }))).toEqual({ id: DEV_USER_ID, name: "Dev", isAdmin: true });
  expect(hasPasskey(DEV_USER_ID)).toBe(false);

  // A second sign-in reuses the same account.
  await handleDevSignIn(request("POST"));
  expect(users.countUsers()).toBe(1);
});
