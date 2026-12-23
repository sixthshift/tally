// The compose file's addresses. Tally believes X-Forwarded-For from one
// address (spec §7.1), so Caddy must get it and nothing else may.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const file = readFileSync(new URL("../../docker/docker-compose.yml", import.meta.url), "utf8")
  .split("\n")
  .filter((line) => !line.trim().startsWith("#"))
  .join("\n");

/** The one value set for `key` in the file. */
function only(key: string): string {
  const found = [...file.matchAll(new RegExp(`^[ -]*${key}: *(\\S+)`, "gm"))].map((match) => match[1] as string);
  expect(found, key).toHaveLength(1);
  return found[0] as string;
}

const toNumber = (address: string) => address.split(".").reduce((n, part) => n * 256 + Number(part), 0);

function contains(range: string, address: string): boolean {
  const [base, bits] = range.split("/") as [string, string];
  const size = 2 ** (32 - Number(bits));
  return Math.floor(toNumber(base) / size) === Math.floor(toNumber(address) / size);
}

test("Tally trusts exactly Caddy's address, and Docker never hands that address to another container", () => {
  const caddy = only("ipv4_address");
  expect(only("TALLY_TRUSTED_PROXY")).toBe(`\${TALLY_TRUSTED_PROXY:-${caddy}}`);
  expect(contains(only("subnet"), caddy)).toBe(true);
  // Without ip_range, Tally would be given Caddy's address, because it starts first.
  const handedOut = only("ip_range");
  expect(contains(only("subnet"), handedOut.split("/")[0] as string)).toBe(true);
  expect(contains(handedOut, caddy)).toBe(false);
});

// Invite and setup tokens are in the address, so a logged address is a leaked token (docs/deploy.md).
test("Caddy logs no address, and replaces what a visitor says theirs is", () => {
  expect(file).toContain("exclude http.log.error http.handlers.reverse_proxy");
  expect(file.match(/^\s*log\b/gm)).toHaveLength(1); // the global one above, not one for the site
  expect(file).toContain("header_up X-Forwarded-For {remote_host}");
});

test("Tally is published to this machine alone", () => {
  expect(file).toContain('- "127.0.0.1:9977:9977"');
});
