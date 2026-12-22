import { createRoute, lazyRouteComponent } from "@tanstack/react-router";
import { Route as rootRoute } from "../../root";

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cards/$id/edit",
  component: lazyRouteComponent(() => import("./page"), "EditCardPage"),
});
