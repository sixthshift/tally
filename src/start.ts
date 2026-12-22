// Start's instance: the middleware every request and every server function
// runs through. Imported on both sides; the middleware bodies are server-only
// and compiled out of the client (src/server/core/middleware.ts).
import { createStart } from "@tanstack/react-start";
import { safeErrors, sameOriginWrites, withSecurityHeaders } from "./server/core/middleware";

export const startInstance = createStart(() => ({
  // Headers outermost, so a refused write still carries them.
  requestMiddleware: [withSecurityHeaders, sameOriginWrites],
  // Outermost around every server function, so it sees validation failures too.
  functionMiddleware: [safeErrors],
}));
