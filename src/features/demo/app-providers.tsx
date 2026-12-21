"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { DemoApplicationProvider } from "@/adapters/mock/demo-application-provider";

/**
 * Single frontend composition root. In demo mode it composes the IndexedDB
 * adapter; future API composition replaces the provider here, not in screens.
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

  // Expose query client for test instrumentation (demo mode only)
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as Record<string, unknown>).__SYMPOSIUM_QUERY_CLIENT__ = queryClient;
    }
    return () => {
      if (process.env.NODE_ENV !== "production") {
        delete (window as unknown as Record<string, unknown>).__SYMPOSIUM_QUERY_CLIENT__;
      }
    };
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <DemoApplicationProvider>{children}</DemoApplicationProvider>
    </QueryClientProvider>
  );
}

