import { createRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import { RouteError, RouteNotFound, RoutePending } from "./components/shell/RouteStates";
import { routeTree } from "./routes/routes";

/**
 * The CSP nonce for this request's inline scripts, from the security-header
 * middleware (src/server/core/middleware.ts). The server builds a router per
 * request, after the middleware has run; in the browser there is none.
 */
function requestNonce(): string | undefined {
  try {
    const context = getGlobalStartContext() as { nonce?: string } | undefined;
    return context?.nonce;
  } catch {
    return undefined;
  }
}

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    // The shell is drawn with no page in it (src/server/shellMode.ts), so the
    // server renders this where the page will go. Without one, a page whose
    // chunk the browser already holds draws during hydration, where the
    // server drew nothing, and hydration fails.
    defaultPendingComponent: () => <RoutePending />,
    // That pending component is on screen from the first paint, so the
    // router's default minimum of 500 ms held every cold open blank for half
    // a second after the page was ready. Gone the moment the page is. The
    // minimum had also been hiding a hydration race, which the root now
    // closes itself (RootComponent in src/routes/root.tsx).
    defaultPendingMinMs: 0,
    // The default 1000 ms stays: on a move between pages the old page stays
    // up that long before a spinner replaces it, and a page's chunk (cached by
    // the service worker) arrives well inside that, so no spinner flashes.
    defaultPendingMs: 1000,
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: RouteNotFound,
    ssr: { nonce: requestNonce() },
  });
}

// Type registration: gives Link, useNavigate and the hooks the tree's paths and search types.
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

declare module "@tanstack/react-start" {
  interface Register {
    ssr: true;
    router: ReturnType<typeof getRouter>;
  }
}
