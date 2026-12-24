"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { DemoApplicationProvider } from "@/adapters/mock/demo-application-provider";
import { ApiApplicationProvider } from "@/adapters/http/api-application-provider";
import { assertApiWiringAllowed, getRuntimeConfiguration } from "@/config/runtime";

/**
 * Single frontend composition root. Demo mode composes the IndexedDB adapter;
 * API mode composes the typed HTTP/Supabase adapter. No screen imports either
 * concrete adapter directly, and API mode never falls back to the demo runtime.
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

  const configuration = getRuntimeConfiguration();

  // Expose query client for test instrumentation (demo mode only)
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production" && configuration.mode === "demo") {
      (window as unknown as Record<string, unknown>).__SYMPOSIUM_QUERY_CLIENT__ = queryClient;
    }
    return () => {
      if (process.env.NODE_ENV !== "production" && configuration.mode === "demo") {
        delete (window as unknown as Record<string, unknown>).__SYMPOSIUM_QUERY_CLIENT__;
      }
    };
  }, [configuration.mode, queryClient]);

  if (configuration.mode === "api") {
    assertApiWiringAllowed(configuration);
  }

  return (
    <QueryClientProvider client={queryClient}>
      {configuration.mode === "api" ? (
        <ApiApplicationProvider apiBaseUrl={configuration.apiBaseUrl ?? undefined}>
          {children}
        </ApiApplicationProvider>
      ) : (
        <DemoApplicationProvider>{children}</DemoApplicationProvider>
      )}
    </QueryClientProvider>
  );
}
