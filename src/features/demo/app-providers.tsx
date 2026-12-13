"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { DemoSession } from "@/domain/identity";

import { demoRuntime, type DemoRuntime } from "@/adapters/mock/demo-runtime";

const DemoRuntimeContext = React.createContext<DemoRuntime | null>(null);

/**
 * Single composition root: one QueryClient and one demo runtime for the app.
 * Screens never choose an adapter themselves.
 */
export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: false,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <DemoRuntimeContext.Provider value={demoRuntime}>
        {children}
      </DemoRuntimeContext.Provider>
    </QueryClientProvider>
  );
}

export function useDemoRuntime(): DemoRuntime {
  const runtime = React.useContext(DemoRuntimeContext);
  if (!runtime) {
    throw new Error("useDemoRuntime must be used inside <AppProviders>.");
  }
  return runtime;
}

export function useDemoSession(): DemoSession {
  const runtime = useDemoRuntime();
  return React.useSyncExternalStore(
    runtime.subscribe,
    runtime.getSnapshot,
    runtime.getServerSnapshot,
  );
}
