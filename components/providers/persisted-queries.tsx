"use client";

import * as React from "react";
import { useQueryClient, type Query } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { useAccounts } from "@/components/providers/account-provider";
import { PERSIST_MAX_AGE, persister, shouldPersist } from "@/lib/query-persist";

/**
 * A reload paints from the last session's cache and refetches stale queries
 * behind it; only a first visit, a new build or another set of mailboxes loads
 * cold. Queries below wait for the restore instead of fetching.
 */
export function PersistedQueries({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const { accounts } = useAccounts();
  const owners = React.useMemo(() => accounts.map((a) => a.email).sort(), [accounts]);
  const signedIn = owners.join(",");
  return (
    <PersistQueryClientProvider
      key={signedIn}
      client={client}
      persistOptions={{
        persister,
        maxAge: PERSIST_MAX_AGE,
        // A new build or another set of mailboxes discards the cache instead of loading it.
        buster: `${process.env.BUILD_STAMP}:${signedIn}`,
        dehydrateOptions: { shouldDehydrateQuery: (query: Query) => shouldPersist(query, owners) },
        hydrateOptions: { defaultOptions: { queries: { gcTime: PERSIST_MAX_AGE } } },
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
