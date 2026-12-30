import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
} from "@tanstack/react-router";
import { HostPage } from "./routes/host";
import { PlayPage } from "./routes/play";

export interface HostSearch {
  readonly code?: string;
  readonly theme?: string;
  readonly seed?: string;
}

function parseHostSearch(search: Record<string, unknown>): HostSearch {
  const result: { code?: string; theme?: string; seed?: string } = {};
  if (typeof search.code === "string") {
    result.code = search.code;
  }
  if (typeof search.theme === "string") {
    result.theme = search.theme;
  }
  if (typeof search.seed === "string") {
    result.seed = search.seed;
  }
  return result;
}

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => <Navigate to="/host" replace />,
});

function HostRoute() {
  const search = hostRoute.useSearch();
  return <HostPage urlCode={search.code} urlTheme={search.theme} urlSeed={search.seed} />;
}

const hostRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/host",
  validateSearch: parseHostSearch,
  component: HostRoute,
});

const playRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/play",
  component: PlayPage,
});

const routeTree = rootRoute.addChildren([indexRoute, hostRoute, playRoute]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
