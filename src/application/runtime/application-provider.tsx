"use client";

import * as React from "react";

import type { AppSession } from "@/domain/identity";

import type { ApplicationRuntime } from "@/application/runtime/application-runtime";

const ApplicationRuntimeContext =
  React.createContext<ApplicationRuntime | null>(null);

export function ApplicationProvider({
  runtime,
  children,
}: {
  runtime: ApplicationRuntime;
  children: React.ReactNode;
}) {
  return (
    <ApplicationRuntimeContext.Provider value={runtime}>
      {children}
    </ApplicationRuntimeContext.Provider>
  );
}

export function useApplicationRuntime(): ApplicationRuntime {
  const runtime = React.useContext(ApplicationRuntimeContext);
  if (!runtime) {
    throw new Error(
      "useApplicationRuntime must be used inside <ApplicationProvider>.",
    );
  }
  return runtime;
}

export function useApplicationSession(): AppSession {
  return useApplicationRuntime().session;
}
