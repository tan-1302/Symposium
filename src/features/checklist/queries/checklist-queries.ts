"use client";

import * as React from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { UUID } from "@/domain/contracts";
import type {
  Checklist,
  ChecklistItem,
  ChecklistList,
  CreateChecklistInput,
  CreateChecklistItemInput,
  ReorderChecklistItemsInput,
  UpdateChecklistInput,
  UpdateChecklistItemInput,
} from "@/domain/checklist";

export function checklistListKey(
  workspaceId: string,
  userId: string,
  status: string,
) {
  return ["workspace", "checklists", workspaceId, userId, status] as const;
}

export function checklistKey(workspaceId: string, userId: string, id: UUID) {
  return ["workspace", "checklist", workspaceId, userId, id] as const;
}

export async function invalidateChecklistState(
  queryClient: QueryClient,
  workspaceId: string,
  userId: string,
  checklistId?: UUID,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: ["workspace", "checklists", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace", "checklist", workspaceId, userId],
    }),
    ...(checklistId
      ? [
          queryClient.invalidateQueries({
            queryKey: checklistKey(workspaceId, userId, checklistId),
          }),
        ]
      : []),
    queryClient.invalidateQueries({
      queryKey: ["workspace-backlinks", "checklist-items", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace", "activity", workspaceId, userId],
    }),
  ]);
}

export const CHECKLIST_PAGE_SIZE = 50;

export interface ChecklistsListState {
  readonly items: ChecklistList["items"];
  readonly total: number;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
  readonly refetch: () => Promise<unknown>;
  readonly hasNextPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly isFetchNextPageError: boolean;
  readonly fetchNextPage: () => void;
}

export function useChecklistsList(
  status: "active" | "archived" | "all" = "active",
  pageSize = CHECKLIST_PAGE_SIZE,
): ChecklistsListState {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const result = useInfiniteQuery<
    ChecklistList,
    Error,
    InfiniteData<ChecklistList, number>,
    ReturnType<typeof checklistListKey>,
    number
  >({
    queryKey: checklistListKey(session.workspaceId, session.userId, status),
    initialPageParam: 0,
    getNextPageParam: (lastPage, _allPages, lastPageParam) => {
      const next = lastPageParam + lastPage.items.length;
      return lastPage.items.length > 0 && next < lastPage.total
        ? next
        : undefined;
    },
    queryFn: async ({ signal, pageParam }) => {
      await runtime.initialize();
      return runtime.workspace.listChecklists(
        { status, limit: pageSize, offset: pageParam },
        signal,
      );
    },
  });

  const merged = React.useMemo(() => {
    const items = new Map<string, ChecklistList["items"][number]>();
    for (const page of result.data?.pages ?? []) {
      for (const checklist of page.items) {
        if (!items.has(checklist.id)) items.set(checklist.id, checklist);
      }
    }
    const pages = result.data?.pages ?? [];
    return {
      items: [...items.values()],
      total: pages[pages.length - 1]?.total ?? 0,
    };
  }, [result.data]);

  const queryRef = React.useRef(result);
  React.useEffect(() => {
    queryRef.current = result;
  }, [result]);
  const requestInFlight = React.useRef(false);
  const fetchNextPage = React.useCallback(() => {
    const current = queryRef.current;
    if (
      requestInFlight.current ||
      current.isFetchingNextPage ||
      !current.hasNextPage ||
      current.isPending
    ) {
      return;
    }
    requestInFlight.current = true;
    void current
      .fetchNextPage({ cancelRefetch: false })
      .catch(() => undefined)
      .finally(() => {
        requestInFlight.current = false;
      });
  }, []);

  return {
    items: merged.items,
    total: merged.total,
    isPending: result.isPending,
    isError: result.isError,
    error: result.error,
    refetch: result.refetch,
    hasNextPage: Boolean(result.hasNextPage),
    isFetchingNextPage: result.isFetchingNextPage,
    isFetchNextPageError: result.isFetchNextPageError,
    fetchNextPage,
  };
}

export function useChecklist(id: UUID) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<Checklist>({
    queryKey: checklistKey(session.workspaceId, session.userId, id),
    enabled: id.length > 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.workspace.getChecklist(id, signal);
    },
  });
}

export function useCreateChecklist() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: {
      input: CreateChecklistInput;
      idempotencyKey: string;
    }) =>
      runtime.workspace.createChecklist(variables.input, {
        idempotencyKey: variables.idempotencyKey,
      }),
    onSuccess: () =>
      invalidateChecklistState(
        queryClient,
        session.workspaceId,
        session.userId,
      ),
  });
}

export function useUpdateChecklist() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { id: UUID; input: UpdateChecklistInput }) =>
      runtime.workspace.updateChecklist(variables.id, variables.input),
    onSuccess: (summary) =>
      invalidateChecklistState(
        queryClient,
        session.workspaceId,
        session.userId,
        summary.id,
      ),
  });
}

export function useArchiveChecklist() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { id: UUID; expectedVersion: number }) =>
      runtime.workspace.archiveChecklist(
        variables.id,
        variables.expectedVersion,
      ),
    onSuccess: (summary) =>
      invalidateChecklistState(
        queryClient,
        session.workspaceId,
        session.userId,
        summary.id,
      ),
  });
}

export function useCreateChecklistItem() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: {
      checklistId: UUID;
      input: CreateChecklistItemInput;
      idempotencyKey: string;
    }) =>
      runtime.workspace.createChecklistItem(
        variables.checklistId,
        variables.input,
        { idempotencyKey: variables.idempotencyKey },
      ),
    onSuccess: (item) =>
      invalidateChecklistState(
        queryClient,
        session.workspaceId,
        session.userId,
        item.checklistId,
      ),
  });
}

export function useUpdateChecklistItem() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: {
      id: UUID;
      input: UpdateChecklistItemInput;
    }): Promise<ChecklistItem> =>
      runtime.workspace.updateChecklistItem(variables.id, variables.input),
    onSuccess: (item) =>
      invalidateChecklistState(
        queryClient,
        session.workspaceId,
        session.userId,
        item.checklistId,
      ),
  });
}

export function useArchiveChecklistItem() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: {
      id: UUID;
      checklistId: UUID;
      expectedVersion: number;
    }) =>
      runtime.workspace.archiveChecklistItem(
        variables.id,
        variables.expectedVersion,
      ),
    onSuccess: (item) =>
      invalidateChecklistState(
        queryClient,
        session.workspaceId,
        session.userId,
        item.checklistId,
      ),
  });
}

export function useReorderChecklistItems() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: {
      checklistId: UUID;
      input: ReorderChecklistItemsInput;
    }) =>
      runtime.workspace.reorderChecklistItems(
        variables.checklistId,
        variables.input,
      ),
    onSuccess: (checklist) =>
      invalidateChecklistState(
        queryClient,
        session.workspaceId,
        session.userId,
        checklist.id,
      ),
  });
}
