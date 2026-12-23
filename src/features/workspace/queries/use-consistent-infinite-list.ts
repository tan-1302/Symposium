"use client";

import * as React from "react";
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";

import {
  fetchConsistentListPage,
  isListConsistencyError,
  type ConsistentListPage,
  type GuardedPageParam,
  type PageShape,
} from "@/application/services/list-consistency";

const MAX_AUTO_RESTARTS = 1;

export interface ConsistentInfiniteListState<TItem> {
  readonly items: TItem[];
  readonly total: number;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
  readonly refetch: () => Promise<unknown>;
  readonly hasNextPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly isFetchNextPageError: boolean;
  readonly isConflict: boolean;
  readonly fetchNextPage: () => void;
  readonly reload: () => void;
}

export interface UseConsistentInfiniteListOptions<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
> {
  readonly queryKey: readonly unknown[];
  readonly pageSize: number;
  readonly enabled?: boolean;
  readonly prepare?: () => Promise<void>;
  readonly fetchPage: (
    offset: number,
    limit: number,
    signal?: AbortSignal,
  ) => Promise<TPage>;
}

/**
 * Shared bounded offset pagination with per-continuation snapshot validation.
 *
 * Semantics: page 1 captures a fingerprint of the ordered head page and total.
 * Each continuation page is accepted only after re-reading the head page and
 * confirming the same snapshot; mismatches never merge. A single automatic
 * restart from page 1 is attempted (and resumes the requested continuation);
 * persistent concurrent mutation surfaces `isConflict` with an explicit
 * reload action instead of claiming completion.
 */
export function useConsistentInfiniteList<
  TItem extends { readonly id: string },
  TPage extends PageShape<TItem>,
>(
  options: UseConsistentInfiniteListOptions<TItem, TPage>,
): ConsistentInfiniteListState<TItem> {
  const { queryKey, pageSize, enabled = true, prepare, fetchPage } = options;
  const queryClient = useQueryClient();
  const keyHash = JSON.stringify(queryKey);
  const queryKeyRef = React.useRef(queryKey);
  const restartRef = React.useRef<{
    key: string;
    attempts: number;
    resume: boolean;
  }>({ key: keyHash, attempts: 0, resume: false });

  const result = useInfiniteQuery<
    ConsistentListPage<TPage>,
    Error,
    InfiniteData<ConsistentListPage<TPage>, GuardedPageParam>,
    readonly unknown[],
    GuardedPageParam
  >({
    queryKey,
    enabled,
    initialPageParam: { offset: 0, snapshot: null },
    getNextPageParam: (lastPage, _allPages, lastPageParam) => {
      if (lastPage.items.length === 0) return undefined;
      const nextOffset = lastPageParam.offset + lastPage.items.length;
      if (nextOffset >= lastPage.total) return undefined;
      return {
        offset: nextOffset,
        snapshot: lastPage.consistencySnapshot,
      };
    },
    queryFn: async ({ signal, pageParam }) => {
      await prepare?.();
      return fetchConsistentListPage({
        pageSize,
        offset: pageParam.offset,
        expectedSnapshot: pageParam.snapshot,
        fetchPage,
        signal,
      });
    },
  });

  const merged = React.useMemo(() => {
    const items = new Map<string, TItem>();
    for (const page of result.data?.pages ?? []) {
      for (const item of page.items) {
        if (!items.has(item.id)) items.set(item.id, item);
      }
    }
    const pages = result.data?.pages ?? [];
    return {
      items: [...items.values()],
      total: pages[pages.length - 1]?.total ?? 0,
    };
  }, [result.data]);

  const queryRef = React.useRef(result);
  const lastKeyRef = React.useRef(keyHash);
  React.useEffect(() => {
    queryKeyRef.current = queryKey;
    queryRef.current = result;
    if (lastKeyRef.current !== keyHash) {
      lastKeyRef.current = keyHash;
      restartRef.current = { key: keyHash, attempts: 0, resume: false };
    }
  }, [keyHash, queryKey, result]);
  const requestInFlight = React.useRef(false);
  const runFetchNext = React.useCallback(() => {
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

  const fetchNextPage = React.useCallback(() => {
    restartRef.current.attempts = 0;
    restartRef.current.resume = false;
    runFetchNext();
  }, [runFetchNext]);

  const reload = React.useCallback(() => {
    restartRef.current = { key: keyHash, attempts: 0, resume: false };
    void queryClient
      .resetQueries({ queryKey: queryKeyRef.current, exact: true })
      .catch(() => undefined);
  }, [keyHash, queryClient]);

  const isConflict =
    result.isFetchNextPageError && isListConsistencyError(result.error);

  React.useEffect(() => {
    if (!isConflict) return;
    const state = restartRef.current;
    if (state.resume) return;
    if (state.attempts >= MAX_AUTO_RESTARTS) return;
    state.attempts += 1;
    state.resume = true;
    void queryClient
      .resetQueries({ queryKey: queryKeyRef.current, exact: true })
      .catch(() => undefined);
  }, [isConflict, keyHash, queryClient]);

  React.useEffect(() => {
    const state = restartRef.current;
    if (!state.resume) return;
    if (result.isFetchNextPageError) return;
    if (result.isError) {
      state.resume = false;
      return;
    }
    if (
      result.isPending ||
      result.isFetching ||
      result.isFetchingNextPage
    ) {
      return;
    }
    const pages = result.data?.pages ?? [];
    if (pages.length !== 1) return;
    state.resume = false;
    if (result.hasNextPage) runFetchNext();
  }, [
    result.data,
    result.hasNextPage,
    result.isError,
    result.isFetchNextPageError,
    result.isFetching,
    result.isFetchingNextPage,
    result.isPending,
    runFetchNext,
  ]);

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
    isConflict,
    fetchNextPage,
    reload,
  };
}
