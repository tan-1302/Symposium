"use client";

import * as React from "react";
import {
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type {
  AdminAuditList,
  AdminJobList,
  AdminOverview,
  AdminUserList,
  ProviderConfig,
  UsagePolicy,
} from "@/domain/admin";
import type {
  AdminAuditQuery,
  AdminJobsQuery,
  AdminUsersQuery,
} from "@/application/services/admin-service";
import { useConsistentInfiniteList } from "@/features/workspace/queries/use-consistent-infinite-list";

export const ADMIN_USERS_PAGE_SIZE = 10;
export const ADMIN_AUDIT_PAGE_SIZE = 15;
export const ADMIN_JOBS_PAGE_SIZE = 10;

const ADMIN_CHANNEL = "symposium.admin.mutations.v1";
const ADMIN_TAB_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `admin-tab-${Math.random().toString(36).slice(2)}`;

export function broadcastAdminMutation(actorId: string): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(ADMIN_CHANNEL);
    channel.postMessage({ kind: "admin-mutation", actorId, senderId: ADMIN_TAB_ID });
    channel.close();
  } catch {
    // Best effort; conflict recovery remains authoritative.
  }
}

export function useAdminMutationSync(actorId: string): void {
  const queryClient = useQueryClient();
  React.useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(ADMIN_CHANNEL);
    } catch {
      return;
    }
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        kind?: string;
        actorId?: string;
        senderId?: string;
      } | null;
      if (
        data?.kind !== "admin-mutation" ||
        data.actorId !== actorId ||
        data.senderId === ADMIN_TAB_ID
      ) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["admin", actorId] });
    };
    return () => {
      channel.onmessage = null;
      channel.close();
    };
  }, [actorId, queryClient]);
}

export function adminKeys(actorId: string) {
  return {
    all: ["admin", actorId] as const,
    overview: ["admin", actorId, "overview"] as const,
    providers: ["admin", actorId, "providers"] as const,
    policy: ["admin", actorId, "policy"] as const,
    users: (query: AdminUsersQuery) =>
      [
        "admin",
        actorId,
        "users",
        query.q ?? "",
        query.status ?? "all",
        query.sponsorship ?? "all",
      ] as const,
    audit: (query: AdminAuditQuery) =>
      [
        "admin",
        actorId,
        "audit",
        query.action ?? "all",
        query.actorId ?? "",
      ] as const,
    jobs: (query: AdminJobsQuery) =>
      [
        "admin",
        actorId,
        "jobs",
        query.state ?? "all",
        query.operation ?? "all",
      ] as const,
  };
}

export function useAdminOverview() {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  return useQuery<AdminOverview>({
    queryKey: adminKeys(actorId).overview,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.admin.getOverview(signal);
    },
  });
}

export function useAdminProviderConfigs() {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  return useQuery<ProviderConfig[]>({
    queryKey: adminKeys(actorId).providers,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.admin.getProviderConfigs(signal);
    },
  });
}

export function useAdminUsagePolicy() {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  return useQuery<UsagePolicy>({
    queryKey: adminKeys(actorId).policy,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.admin.getUsagePolicy(signal);
    },
  });
}

export function useAdminUsers(query: Omit<AdminUsersQuery, "limit" | "offset">) {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  const queryKey = adminKeys(actorId).users(query);
  return useConsistentInfiniteList<
    AdminUserList["items"][number],
    AdminUserList
  >({
    queryKey,
    pageSize: ADMIN_USERS_PAGE_SIZE,
    prepare: () => runtime.initialize(),
    fetchPage: (offset, limit, signal) =>
      runtime.admin.listUsers({ ...query, limit, offset }, signal),
  });
}

export function useAdminAudit(query: Omit<AdminAuditQuery, "limit" | "offset">) {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  const queryKey = adminKeys(actorId).audit(query);
  return useConsistentInfiniteList<
    AdminAuditList["items"][number],
    AdminAuditList
  >({
    queryKey,
    pageSize: ADMIN_AUDIT_PAGE_SIZE,
    prepare: () => runtime.initialize(),
    fetchPage: (offset, limit, signal) =>
      runtime.admin.listAudit({ ...query, limit, offset }, signal),
  });
}

export function useAdminJobs(query: Omit<AdminJobsQuery, "limit" | "offset">) {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  const queryKey = adminKeys(actorId).jobs(query);
  return useConsistentInfiniteList<
    AdminJobList["items"][number],
    AdminJobList
  >({
    queryKey,
    pageSize: ADMIN_JOBS_PAGE_SIZE,
    prepare: () => runtime.initialize(),
    fetchPage: (offset, limit, signal) =>
      runtime.admin.listJobs({ ...query, limit, offset }, signal),
  });
}

export function useAdminInvalidate() {
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();
  const actorId = runtime.session.userId;
  return React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin", actorId] });
    broadcastAdminMutation(actorId);
  }, [actorId, queryClient]);
}
