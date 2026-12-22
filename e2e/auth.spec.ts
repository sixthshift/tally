// The HTTP rules of docs/spec.md §7.5: security headers on every response,
// and a cross-origin write refused. The login journeys (setup, signing out
// and in, invites) are in journeys.spec.ts.
import { expect, test } from "./fixtures";

test("every response carries the security headers", async ({ page }) => {
  for (const path of ["/", "/signin", "/api/health"]) {
    const response = await page.request.get(path);
    const headers = response.headers();
    expect(headers["content-security-policy"], path).toMatch(/^default-src 'self'; script-src 'self' 'nonce-[A-Za-z0-9+/=]+';/);
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["referrer-policy"], path).toBe("no-referrer");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["permissions-policy"], path).toContain("camera=(self)");
    // The e2e server's public URL is http://, so no HSTS.
    expect(headers["strict-transport-security"], path).toBeUndefined();
  }
  // Built assets are served by Nitro before Start's middleware; they carry the headers too.
  const shell = await (await page.request.get("/")).text();
  const asset = shell.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  expect(asset).toBeDefined();
  const assetHeaders = (await page.request.get(asset!)).headers();
  expect(assetHeaders["x-content-type-options"]).toBe("nosniff");
  expect(assetHeaders["content-security-policy"]).toContain("frame-ancestors 'none'");
});

test("a cross-origin write is refused", async ({ page }) => {
  for (const path of ["/api/auth/sign-out", "/api/invite"]) {
    const response = await page.request.post(path, { headers: { origin: "https://evil.example" }, data: {} });
    expect(response.status(), path).toBe(403);
  }
});

test("a stranger is sent to sign in, and a production build has no passkey-free dev sign-in, even with TALLY_DEV_LOGIN=1", async ({ page, open, baseURL }) => {
  expect((await page.request.get("/api/dev/signin")).status()).toBe(404);
  // Same-origin, as the sign-in page would send it, so the cross-origin guard lets it through to routing.
  expect((await page.request.post("/api/dev/signin", { headers: { origin: baseURL! }, data: {} })).status()).toBe(404);
  // Signed out with nothing on this phone, every page but the login ones leads here (docs/spec.md §10).
  await open("/");
  await expect(page).toHaveURL("/signin");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip passkey (dev)" })).toHaveCount(0);
});
