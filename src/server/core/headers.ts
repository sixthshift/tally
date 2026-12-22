// The security headers (docs/spec.md §7.5), as pure functions: the request
// middleware (./middleware.ts) stamps them on everything Start answers, and
// vite.config.ts hands the request-independent ones to Nitro for the built
// assets it serves itself.

/** A fresh CSP nonce: 16 random bytes, base64. */
export function newNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
}

/**
 * The Content-Security-Policy. Nothing from another origin, ever. The shell's
 * inline scripts (the theme script and Start's hydration data, which change
 * per request, so a hash cannot cover them) carry `nonce`.
 *
 * Dev is looser for scripts and styles alone: Vite injects inline module
 * scripts and `<style>` tags of its own that carry no nonce.
 */
export function contentSecurityPolicy(nonce: string, dev: boolean): string {
  const script = dev ? "script-src 'self' 'unsafe-inline'" : `script-src 'self' 'nonce-${nonce}'`;
  const style = dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'";
  return [
    "default-src 'self'",
    script,
    style,
    // data: for barcodes drawn to an image, blob: for photo previews.
    "img-src 'self' data: blob:",
    // data: for the small font files Vite inlines into the stylesheet.
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Every security header for one response. Pure. */
export function securityHeaders(options: { nonce: string; https: boolean; dev: boolean }): Record<string, string> {
  return {
    "Content-Security-Policy": contentSecurityPolicy(options.nonce, options.dev),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    // The camera for card photos, from Tally itself; nothing else.
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
    ...(options.https ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains" } : {}),
  };
}

/**
 * The headers for static files, which Nitro serves without reaching Start:
 * no inline script to allow, so no nonce. HSTS rides on the pages, which is
 * where browsers pick it up.
 */
export function staticAssetHeaders(): Record<string, string> {
  return { ...securityHeaders({ nonce: "", https: false, dev: false }), "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'" };
}

/**
 * Nitro's route rules for every file it serves itself, without reaching
 * Start: the built assets, and public/'s root files (the service worker, the
 * manifest, the icons). Each gets `staticAssetHeaders`. Read by vite.config.ts;
 * test/server/middleware.test.ts checks that every file in public/ is covered.
 *
 * /sw.js is `no-store` so that going back a version reaches the phones. A
 * browser holding a copy asks only for a newer file, and Nitro answers an
 * older build's with 304, so the phone would keep the newer app.
 */
export function staticRouteRules(): Record<string, { headers: Record<string, string> }> {
  const headers = staticAssetHeaders();
  const paths = ["/assets/**", "/manifest.webmanifest", "/apple-touch-icon.png", "/icons/**"];
  return { ...Object.fromEntries(paths.map((path) => [path, { headers }])), "/sw.js": { headers: { ...headers, "Cache-Control": "no-store" } } };
}
