import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { expect, test } from "vitest";
import { contentSecurityPolicy, newNonce, securityHeaders, staticAssetHeaders, staticRouteRules } from "../../src/server/core/headers";
import { isSameOriginWrite } from "../../src/server/core/middleware";

const ORIGIN = "https://tally.example.com";

test("the security headers: strict CSP with the nonce, no referrer, nosniff, no framing, camera for self only", () => {
  const headers = securityHeaders({ nonce: "abc123", https: false, dev: false });
  expect(headers["Content-Security-Policy"]).toBe(
    "default-src 'self'; script-src 'self' 'nonce-abc123'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  );
  expect(headers["Referrer-Policy"]).toBe("no-referrer");
  expect(headers["X-Content-Type-Options"]).toBe("nosniff");
  expect(headers["Permissions-Policy"]).toContain("camera=(self)");
  expect(headers["Strict-Transport-Security"]).toBeUndefined();
});

test("HSTS only when the public URL is https", () => {
  expect(securityHeaders({ nonce: "n", https: true, dev: false })["Strict-Transport-Security"]).toBe("max-age=63072000; includeSubDomains");
});

test("the CSP names no other origin, in production or dev", () => {
  for (const dev of [false, true]) expect(contentSecurityPolicy("n", dev)).not.toMatch(/https?:|\*/);
});

test("each nonce is fresh", () => {
  expect(newNonce()).not.toBe(newNonce());
  expect(Buffer.from(newNonce(), "base64")).toHaveLength(16);
});

test("writes must come from the public origin; reads may come from anywhere", () => {
  const req = (method: string, origin?: string) => new Request(`${ORIGIN}/_serverFn/x`, { method, headers: origin ? { origin } : {} });
  expect(isSameOriginWrite(req("POST", ORIGIN), ORIGIN)).toBe(true);
  expect(isSameOriginWrite(req("POST", "https://evil.example"), ORIGIN)).toBe(false);
  expect(isSameOriginWrite(req("POST", "http://tally.example.com"), ORIGIN)).toBe(false);
  expect(isSameOriginWrite(req("POST"), ORIGIN)).toBe(false);
  expect(isSameOriginWrite(req("DELETE", "null"), ORIGIN)).toBe(false);
  expect(isSameOriginWrite(req("GET", "https://evil.example"), ORIGIN)).toBe(true);
  expect(isSameOriginWrite(req("HEAD"), ORIGIN)).toBe(true);
});

test("static assets get every header but the nonce", () => {
  const headers = staticAssetHeaders();
  expect(headers["X-Content-Type-Options"]).toBe("nosniff");
  expect(headers["Referrer-Policy"]).toBe("no-referrer");
  expect(headers["Content-Security-Policy"]).toBe("default-src 'self'; frame-ancestors 'none'");
});

test("Nitro's route rules give the headers to every file it serves itself: assets, the worker, and all of public/", () => {
  const rules = staticRouteRules();
  const covered = (path: string) => Object.keys(rules).some((rule) => (rule.endsWith("/**") ? path.startsWith(rule.slice(0, -2)) : path === rule));
  const publicDir = join(import.meta.dirname, "../../public");
  const files = readdirSync(publicDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `/${relative(publicDir, join(entry.parentPath, entry.name)).split(sep).join("/")}`);
  for (const path of [...files, "/sw.js", "/assets/index-abc.js"]) expect(covered(path), path).toBe(true);
  for (const [path, rule] of Object.entries(rules)) if (path !== "/sw.js") expect(rule.headers, path).toEqual(staticAssetHeaders());
});

test("the service worker alone is never kept by the browser, so an older server's copy is fetched too (docs/spec.md §7.5)", () => {
  const { "/sw.js": worker, ...others } = staticRouteRules();
  expect(worker?.headers).toEqual({ ...staticAssetHeaders(), "Cache-Control": "no-store" });
  for (const [path, rule] of Object.entries(others)) expect(rule.headers, path).not.toHaveProperty("Cache-Control");
});
