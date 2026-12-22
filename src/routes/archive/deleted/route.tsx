import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Route as rootRoute } from "../../root";

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: "/archive/deleted",
  component: lazyRouteComponent(() => import("./page"), "DeletedCardsPage"),
});
