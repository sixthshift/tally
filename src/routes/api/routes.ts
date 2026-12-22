// The server routes (/api/*), added to the tree on the server only: their handlers import the store.

import { authRoute } from "./auth";
import { devLoginRoute } from "./devLogin";
import { e2eRoute } from "./e2e";
import { healthRoute } from "./health";
import { inviteRoute } from "./invite";
import { cardPhotosRoute, photoRoute } from "./photos";

// The e2e seed route exists only in a build made for the e2e suite (src/routes/api/e2e.ts),
// and the passkey-free dev sign-in only in the dev server (src/routes/api/devLogin.ts).
export const apiRoutes = [
  healthRoute,
  authRoute,
  inviteRoute,
  cardPhotosRoute,
  photoRoute,
  ...(__TALLY_E2E__ ? [e2eRoute] : []),
  ...(import.meta.env.DEV ? [devLoginRoute] : []),
] as const;
