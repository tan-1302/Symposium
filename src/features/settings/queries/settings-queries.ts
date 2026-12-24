"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type {
  AccountExportPreview,
  AccountUsageSummary,
  CredentialList,
  UserSettings,
} from "@/domain/account";
import { broadcastAccountMutation } from "@/features/account/account-sync";

export function settingsKey(workspaceId: string, userId: string) {
  return ["account", "settings", workspaceId, userId] as const;
}

export function credentialsKey(workspaceId: string, userId: string) {
  return ["account", "credentials", workspaceId, userId] as const;
}

export function usageSummaryKey(workspaceId: string, userId: string) {
  return ["account", "usage", workspaceId, userId] as const;
}

export function exportPreviewKey(workspaceId: string, userId: string) {
  return ["account", "export", workspaceId, userId] as const;
}

export function useSettings() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<UserSettings>({
    queryKey: settingsKey(session.workspaceId, session.userId),
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.account.getSettings(signal);
    },
  });
}

export function useCredentials() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<CredentialList>({
    queryKey: credentialsKey(session.workspaceId, session.userId),
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.account.listCredentials(signal);
    },
  });
}

export function useUsageSummary() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<AccountUsageSummary>({
    queryKey: usageSummaryKey(session.workspaceId, session.userId),
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.account.getUsageSummary(signal);
    },
  });
}

export function useExportPreview(enabled: boolean) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<AccountExportPreview>({
    queryKey: exportPreviewKey(session.workspaceId, session.userId),
    enabled,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.account.getExportPreview(signal);
    },
  });
}

export function useAccountQueryInvalidation() {
  const queryClient = useQueryClient();
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return React.useCallback(
    async (
      resource: "profile" | "settings" | "credentials" | "usage" | "export",
    ) => {
      await queryClient.invalidateQueries({
        queryKey: ["account", resource, session.workspaceId, session.userId],
      });
      if (resource !== "export") {
        broadcastAccountMutation(session, [
          resource === "usage" ? "usage" : resource,
        ]);
      }
    },
    [queryClient, session],
  );
}

