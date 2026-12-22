// A software passkey, enough to run Better Auth's registration and sign-in
// ceremonies and Tally's PIN step-up in-process: one P-256 key per
// credential, "none" attestation, user presence and verification always set.
// Plus a cookie jar, since each ceremony is two requests tied by a cookie.
import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto";
import { handleAuth } from "../../src/routes/api/auth";

export const ORIGIN = "http://localhost:9977";
const RP_ID = "localhost";

// --- CBOR, only the shapes WebAuthn needs: ints, byte and text strings, maps.

function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  const b = Buffer.alloc(5);
  b[0] = (major << 5) | 26;
  b.writeUInt32BE(n, 1);
  return b;
}

type Cbor = number | string | Uint8Array | Map<number | string, Cbor>;

function cbor(value: Cbor): Buffer {
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), Buffer.from(value)]);
  const parts = [head(5, value.size)];
  for (const [k, v] of value) parts.push(cbor(k), cbor(v));
  return Buffer.concat(parts);
}

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest();

type Credential = { id: Buffer; privateKey: KeyObject; counter: number; userHandle: string };

export class SoftAuthenticator {
  readonly credentials: Credential[] = [];

  constructor(readonly origin: string = ORIGIN) {}

  /** Answer `navigator.credentials.create` options as @simplewebauthn/browser would. */
  register(options: { challenge: string; user: { id: string } }): Record<string, unknown> {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = publicKey.export({ format: "jwk" });
    const id = randomBytes(16);
    const cose = cbor(
      new Map<number, Cbor>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x!, "base64url")],
        [-3, Buffer.from(jwk.y!, "base64url")],
      ])
    );
    const credIdLength = Buffer.from([id.length >> 8, id.length & 255]);
    const authData = Buffer.concat([sha256(RP_ID), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), credIdLength, id, cose]);
    const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin: this.origin, crossOrigin: false }));
    const attestationObject = cbor(
      new Map<string, Cbor>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ])
    );
    this.credentials.push({ id, privateKey, counter: 0, userHandle: options.user.id });
    return {
      id: b64url(id),
      rawId: b64url(id),
      type: "public-key",
      response: { clientDataJSON: b64url(clientDataJSON), attestationObject: b64url(attestationObject), transports: ["internal"] },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }

  /** Answer `navigator.credentials.get` options, signing with the first allowed credential this authenticator holds. */
  assert(options: { challenge: string; allowCredentials?: { id: string }[] }, overrides: { origin?: string } = {}): Record<string, unknown> {
    const allowed = options.allowCredentials?.map((c) => c.id);
    const credential = this.credentials.find((c) => !allowed?.length || allowed.includes(b64url(c.id)));
    if (!credential) throw new Error("No credential on this authenticator is allowed");
    credential.counter += 1;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(credential.counter);
    const authData = Buffer.concat([sha256(RP_ID), Buffer.from([0x05]), counter]);
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.get", challenge: options.challenge, origin: overrides.origin ?? this.origin, crossOrigin: false })
    );
    const signature = sign("sha256", Buffer.concat([authData, sha256(clientDataJSON)]), credential.privateKey);
    return {
      id: b64url(credential.id),
      rawId: b64url(credential.id),
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authData),
        signature: b64url(signature),
        userHandle: credential.userHandle,
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }
}

/** Cookies across requests to /api/auth/*, as a browser would keep them. */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  take(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(";");
      const [name, ...rest] = pair!.split("=");
      const value = rest.join("=");
      const expired = attributes.some((a) => /max-age=0\b/i.test(a.trim())) || value === "";
      if (expired) this.cookies.delete(name!.trim());
      else this.cookies.set(name!.trim(), value);
    }
  }

  get size(): number {
    return this.cookies.size;
  }
}

/** One request to Better Auth through Tally's /api/auth route, keeping cookies in `jar`. */
export async function authRequest(
  jar: CookieJar,
  method: "GET" | "POST",
  path: string,
  options: { body?: unknown; headers?: Record<string, string>; query?: Record<string, string>; peer?: string } = {}
): Promise<{ status: number; body: any; response: Response }> {
  const url = new URL(`/api/auth${path}`, ORIGIN);
  for (const [k, v] of Object.entries(options.query ?? {})) url.searchParams.set(k, v);
  const headers: Record<string, string> = { origin: ORIGIN, cookie: jar.header(), ...options.headers };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const request = new Request(url, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  // The socket's peer, as Nitro's Bun server puts it on the request.
  if (options.peer !== undefined) Object.defineProperty(request, "ip", { value: options.peer });
  const response = await handleAuth(request);
  jar.take(response);
  const text = await response.clone().text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: response.status, body, response };
}

/** The whole registration ceremony through a link, as the browser runs it. */
export async function registerThroughLink(jar: CookieJar, authenticator: SoftAuthenticator, token: string, name?: string) {
  const headers = { "x-tally-redeem": token };
  const options = await authRequest(jar, "GET", "/passkey/generate-register-options", { headers, query: name === undefined ? {} : { context: name } });
  if (options.status !== 200) return options;
  const response = authenticator.register(options.body);
  return authRequest(jar, "POST", "/passkey/verify-registration", { headers, body: { response, createSession: true } });
}

/** The whole passkey sign-in ceremony. */
export async function signInWithPasskey(jar: CookieJar, authenticator: SoftAuthenticator) {
  const options = await authRequest(jar, "GET", "/passkey/generate-authenticate-options");
  if (options.status !== 200) return options;
  return authRequest(jar, "POST", "/passkey/verify-authentication", { body: { response: authenticator.assert(options.body) } });
}
