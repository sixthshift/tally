// Who is asking, for the login rate limits (docs/spec.md §7.1). The address
// is the socket's peer, unless that peer is the reverse proxy named by
// TALLY_TRUSTED_PROXY, in which case it is the address the proxy put in
// X-Forwarded-For. Anyone else's X-Forwarded-For is ignored: a client
// talking to Tally directly could otherwise pick a fresh rate-limit bucket
// for every request, or push everyone into one shared bucket.
//
// Better Auth is then told the answer through one header of Tally's own
// (`CLIENT_IP_HEADER`), set by src/routes/api/auth.ts on every request it
// passes on, and reads no other.
import { BlockList, isIP } from "node:net";

/** The header the auth route hands Better Auth the resolved address in. Whatever a client sends under this name is overwritten. */
export const CLIENT_IP_HEADER = "x-tally-client-ip";

/** `::ffff:203.0.113.7` is 203.0.113.7: Bun reports IPv4 peers on a dual-stack socket that way. Pure. */
function plain(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  return mapped ? mapped[1]! : address;
}

const family = (address: string): "ipv4" | "ipv6" | null => (isIP(address) === 4 ? "ipv4" : isIP(address) === 6 ? "ipv6" : null);

/**
 * The trusted proxy, as a matcher: one IP address or CIDR range, such as
 * `172.18.0.0/16` for a Docker network, or several, comma-separated (a proxy
 * reached over both IPv4 and IPv6). Null when unset. Throws on any entry that
 * is neither, so a typo fails the start rather than trusting nothing (or
 * everything) by surprise.
 */
export function trustedProxy(value: string | undefined): BlockList | null {
  const entries = (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (entries.length === 0) return null;
  const list = new BlockList();
  for (const raw of entries) {
    const [address, prefix, ...rest] = raw.split("/");
    const kind = address ? family(plain(address)) : null;
    const bits = prefix === undefined ? undefined : /^\d{1,3}$/.test(prefix) ? Number(prefix) : Number.NaN;
    if (kind === null || rest.length > 0 || Number.isNaN(bits) || (bits !== undefined && bits > (kind === "ipv4" ? 32 : 128))) {
      throw new Error(
        "TALLY_TRUSTED_PROXY must be IP addresses or CIDR ranges, comma-separated, such as 172.18.0.0/16. Leave it unset when nothing sits in front of Tally."
      );
    }
    if (bits === undefined) list.addAddress(plain(address!), kind);
    else list.addSubnet(plain(address!), bits, kind);
  }
  return list;
}

function isTrusted(address: string, proxy: BlockList): boolean {
  const kind = family(address);
  return kind !== null && proxy.check(address, kind);
}

/**
 * The client's address. Pure.
 * - No trusted proxy, or a peer that isn't it: the peer.
 * - The trusted proxy: the rightmost address in X-Forwarded-For, which is
 *   the one the proxy itself saw. A proxy that appends instead of replacing
 *   still puts the true peer last; anything further left is the client's own
 *   claim and is ignored.
 * - The trusted proxy with no usable X-Forwarded-For: the peer, so the
 *   request is still counted, never dropped into a shared "unknown" bucket.
 * Undefined only when the runtime gives no peer at all.
 */
export function clientIp(peer: string | undefined, forwardedFor: string | null, proxy: BlockList | null): string | undefined {
  const socket = peer ? plain(peer) : undefined;
  if (socket === undefined || proxy === null || !isTrusted(socket, proxy)) return socket;
  const last = forwardedFor?.split(",").at(-1)?.trim();
  const forwarded = last ? plain(last) : undefined;
  return forwarded !== undefined && family(forwarded) !== null ? forwarded : socket;
}

/**
 * What a limit of Tally's own counts an address as: itself, or for IPv6 its
 * /64 network, since one home or phone holds a whole one. Better Auth's
 * limiter does the same. Pure.
 */
export function limitedAs(address: string): string {
  if (family(address) !== "ipv6") return address;
  const [head = "", tail] = address.split("%")[0]!.split("::");
  const groups = (part: string) => (part === "" ? [] : part.split(":"));
  const [first, last] = [groups(head), groups(tail ?? "")];
  const all = [...first, ...Array<string>(Math.max(0, 8 - first.length - last.length)).fill("0"), ...last];
  return `${all
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":")}::/64`;
}

/** The socket peer of a request, as Nitro's Bun server (srvx) exposes it. Undefined under tests that build their own Request. */
export function peerOf(request: Request): string | undefined {
  const ip = (request as Request & { ip?: unknown }).ip;
  return typeof ip === "string" && ip !== "" ? ip : undefined;
}
