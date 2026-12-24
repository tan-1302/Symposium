"use client";

import * as React from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type {
  ProfileStats,
  UpdateUserProfileInput,
  UserProfile,
} from "@/domain/account";
import type { ActivityList } from "@/domain/collections";
import { broadcastAccountMutation } from "@/features/account/account-sync";

export function profileKey(workspaceId: string, userId: string) {
  return ["account", "profile", workspaceId, userId] as const;
}

export function profileStatsKey(workspaceId: string, userId: string) {
  return ["account", "stats", workspaceId, userId] as const;
}

export function profileActivityKey(
  workspaceId: string,
  userId: string,
  limit: number,
) {
  return ["account", "activity", workspaceId, userId, limit] as const;
}

export function useProfile() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<UserProfile>({
    queryKey: profileKey(session.workspaceId, session.userId),
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.account.getProfile(signal);
    },
  });
}

export function useUpdateProfile() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateUserProfileInput) =>
      runtime.account.updateProfile(input),
    onSuccess: (profile) => {
      queryClient.setQueryData(
        profileKey(session.workspaceId, session.userId),
        profile,
      );
      void queryClient.invalidateQueries({
        queryKey: profileKey(session.workspaceId, session.userId),
      });
      broadcastAccountMutation(session, ["profile"]);
    },
  });
}

export function useProfileStats() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<ProfileStats>({
    queryKey: profileStatsKey(session.workspaceId, session.userId),
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.account.getStats(signal);
    },
  });
}

export const PROFILE_ACTIVITY_LIMIT = 20;

export function useProfileActivity(limit = PROFILE_ACTIVITY_LIMIT) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<ActivityList>({
    queryKey: React.useMemo(
      () => profileActivityKey(session.workspaceId, session.userId, limit),
      [session.workspaceId, session.userId, limit],
    ),
    staleTime: 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.workspace.listActivity({ limit }, signal);
    },
  });
}
