import { Route as activity } from "./activity/route";
import { Route as deletedCards } from "./archive/deleted/route";
import { Route as archive } from "./archive/route";
import { Route as card } from "./cards/card/route";
import { Route as editCard } from "./cards/edit/route";
import { Route as newCard } from "./cards/new/route";
import { Route as home } from "./home/route";
import { Route as invite } from "./invite/route";
import { Route as link } from "./link/route";
import { Route as root } from "./root";
import { Route as devices } from "./settings/devices/route";
import { Route as settings } from "./settings/route";
import { Route as server } from "./settings/server/route";
import { Route as wallet } from "./settings/wallet/route";
import { Route as setup } from "./setup/route";
import { Route as signin } from "./signin/route";

// /api/* is served by the server alone: its handlers import the store, and
// the browser never routes there, it fetches. Vite fixes import.meta.env.SSR
// at build time, so the client bundle drops this branch and the modules
// behind it. The type stays the full list so both sides see one tree.
const api = import.meta.env.SSR ? (await import("./api/routes")).apiRoutes : ([] as unknown as typeof import("./api/routes").apiRoutes);

export const routeTree = root.addChildren([
  home,
  newCard,
  card,
  editCard,
  archive,
  deletedCards,
  activity,
  setup,
  invite,
  link,
  signin,
  settings,
  wallet,
  devices,
  server,
  ...api,
]);
