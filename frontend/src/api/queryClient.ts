import { QueryCache, QueryClient } from "@tanstack/react-query";
import { handleServiceOutage } from "./serviceOutage";

// All five default to on in v5 — a query only refetches when something asks it to.
export const queryDefaults = {
  retry: false,
  retryOnMount: false,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

// Cache callbacks fire once per query, not per component: one place to catch a dead service.
// Mutations report their own failures, so only reads announce an outage.
export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        handleServiceOutage(error, () => void client.refetchQueries({ type: "active" }));
      },
    }),
    defaultOptions: { queries: { ...queryDefaults, staleTime: 30_000 } },
  });
  return client;
}
