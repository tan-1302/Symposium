"use client";

import * as React from "react";
import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { PlaygroundData } from "@/application/services/knowledge-service";
import type { EntityRef } from "@/domain/contracts";
import type { ChecklistItemBacklink } from "@/domain/checklist";
import { GRAPH_PAGE_DEFAULT_LIMIT } from "@/domain/graph";
import type { KnowledgeSearchResult } from "@/domain/graph";
import type { NoteList, NoteSummary } from "@/domain/notes";
import type { AttachmentServerDTO } from "@/domain/workspace-attachments";

export interface EntityOption {
  readonly ref: EntityRef;
  readonly kind: string;
  readonly title: string;
  readonly safeSummary: string;
  readonly archived: boolean;
}

export const ENTITY_BACKLINK_PAGE_SIZE = 50;

function optionKey(ref: EntityRef): string {
  return `${ref.type}:${ref.id}`;
}

function mergeEntityOptionPages(
  pages: readonly PlaygroundData[],
): EntityOption[] {
  const options = new Map<string, EntityOption>();
  for (const page of pages) {
    for (const node of page.snapshot.nodes) {
      const ref: EntityRef = { type: "observation", id: node.id };
      options.set(optionKey(ref), {
        ref,
        kind: node.kind,
        title: node.title,
        safeSummary: node.safeSummary,
        archived: node.status === "archived",
      });
    }
    for (const link of page.snapshot.relationships) {
      const ref: EntityRef = { type: "connection", id: link.id };
      options.set(optionKey(ref), {
        ref,
        kind: link.kind,
        title: link.title ?? link.kind.replace(/-/g, " "),
        safeSummary: link.safeSummary,
        archived: link.status === "archived",
      });
    }
  }
  return [...options.values()];
}

function searchResultToOption(result: KnowledgeSearchResult): EntityOption {
  return {
    ref: {
      type: result.type === "node" ? "observation" : "connection",
      id: result.id,
    },
    kind: result.kind,
    title: result.title,
    safeSummary: result.safeSummary,
    archived: false,
  };
}

export function workspaceEntitiesKey(workspaceId: string, userId: string) {
  return ["workspace-entities", workspaceId, userId] as const;
}

export function workspaceEntitySearchKey(
  workspaceId: string,
  userId: string,
  term: string,
) {
  return ["workspace-entity-search", workspaceId, userId, term] as const;
}

export interface WorkspaceEntityOptionsState {
  readonly data: EntityOption[] | undefined;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly error: Error | null;
  readonly refetch: () => Promise<unknown>;
  readonly hasNextPage: boolean;
  readonly isFetchingNextPage: boolean;
  readonly isFetchNextPageError: boolean;
  readonly pageCount: number;
  readonly fetchNextPage: () => void;
}

/**
 * Bounded cursor-paginated workspace entity catalog reused by Notes,
 * Checklist and Collections association pickers. Pages are merged by
 * canonical entity UUID so continuation never duplicates options.
 */
export function useWorkspaceEntityOptions(): WorkspaceEntityOptionsState {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const query = useInfiniteQuery<
    PlaygroundData,
    Error,
    InfiniteData<PlaygroundData, string | null>,
    ReturnType<typeof workspaceEntitiesKey>,
    string | null
  >({
    queryKey: workspaceEntitiesKey(session.workspaceId, session.userId),
    staleTime: 10_000,
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage.snapshot.nextCursor ?? undefined,
    queryFn: async ({ signal, pageParam }) => {
      await runtime.initialize();
      return runtime.knowledge.getPlaygroundData({
        cursor: pageParam,
        limit: GRAPH_PAGE_DEFAULT_LIMIT,
        signal,
      });
    },
  });

  const data = React.useMemo(
    () =>
      query.data ? mergeEntityOptionPages(query.data.pages) : undefined,
    [query.data],
  );

  const queryRef = React.useRef(query);
  React.useEffect(() => {
    queryRef.current = query;
  }, [query]);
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
    data,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    hasNextPage: Boolean(query.hasNextPage),
    isFetchingNextPage: query.isFetchingNextPage,
    isFetchNextPageError: query.isFetchNextPageError,
    pageCount: query.data?.pages.length ?? 0,
    fetchNextPage,
  };
}

/**
 * Bounded workspace-wide safe entity search (existing repository search
 * contract). Search is never restricted to already loaded graph pages and
 * automatically scopes cache keys by active workspace and actor.
 */
export function useWorkspaceEntitySearch(term: string) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const normalized = term.trim();
  return useQuery<EntityOption[]>({
    queryKey: workspaceEntitySearchKey(
      session.workspaceId,
      session.userId,
      normalized,
    ),
    enabled: normalized.length >= 2,
    staleTime: 10_000,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      const results = await runtime.knowledge.search(
        { text: normalized },
        signal,
      );
      const options = new Map<string, EntityOption>();
      for (const result of results) {
        const option = searchResultToOption(result);
        options.set(optionKey(option.ref), option);
      }
      return [...options.values()];
    },
  });
}

export function entityNotesKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "workspace-backlinks",
    "notes",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export interface EntityNotesState {
  readonly items: NoteSummary[];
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

function mergeNotePages(
  pages: readonly NoteList[],
): { items: NoteSummary[]; total: number } {
  const items = new Map<string, NoteSummary>();
  for (const page of pages) {
    for (const note of page.items) {
      if (!items.has(note.id)) items.set(note.id, note);
    }
  }
  return {
    items: [...items.values()],
    total: pages[pages.length - 1]?.total ?? 0,
  };
}

/**
 * Entity-scoped note backlinks use the existing entity-filtered `listNotes`
 * contract with bounded offset pages and explicit continuation.
 */
export function useEntityNotes(entityRef: EntityRef | null): EntityNotesState {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const query = useInfiniteQuery<
    NoteList,
    Error,
    InfiniteData<NoteList, number>,
    readonly unknown[],
    number
  >({
    queryKey: entityRef
      ? entityNotesKey(session.workspaceId, session.userId, entityRef)
      : (["workspace-backlinks", "notes", "none"] as const),
    enabled: entityRef !== null,
    initialPageParam: 0,
    getNextPageParam: (lastPage, _allPages, lastPageParam) => {
      const next = lastPageParam + lastPage.items.length;
      return lastPage.items.length > 0 && next < lastPage.total
        ? next
        : undefined;
    },
    queryFn: async ({ signal, pageParam }) => {
      if (!entityRef) return { items: [], total: 0 };
      await runtime.initialize();
      return runtime.workspace.listNotes(
        {
          entityType: entityRef.type,
          entityId: entityRef.id,
          status: "all",
          limit: ENTITY_BACKLINK_PAGE_SIZE,
          offset: pageParam,
        },
        signal,
      );
    },
  });

  const merged = React.useMemo(
    () => mergeNotePages(query.data?.pages ?? []),
    [query.data],
  );

  const queryRef = React.useRef(query);
  React.useEffect(() => {
    queryRef.current = query;
  }, [query]);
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
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    hasNextPage: Boolean(query.hasNextPage),
    isFetchingNextPage: query.isFetchingNextPage,
    isFetchNextPageError: query.isFetchNextPageError,
    fetchNextPage,
  };
}

export type EntityChecklistBacklink = ChecklistItemBacklink;

export function entityChecklistItemsKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "workspace-backlinks",
    "checklist-items",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

/**
 * Complete entity-scoped checklist backlinks. The service uses the indexed
 * association lookup when available and otherwise bounded paged retrieval;
 * no fixed prefix of checklists can hide a valid linked task.
 */
export function useEntityChecklistItems(entityRef: EntityRef | null) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<EntityChecklistBacklink[]>({
    queryKey: entityRef
      ? entityChecklistItemsKey(session.workspaceId, session.userId, entityRef)
      : (["workspace-backlinks", "checklist-items", "none"] as const),
    enabled: entityRef !== null,
    queryFn: async ({ signal }) => {
      if (!entityRef) return [];
      await runtime.initialize();
      return runtime.workspace.listEntityChecklistBacklinks(entityRef, signal);
    },
  });
}

export function workspaceAttachmentsKey(
  workspaceId: string,
  userId: string,
  parentType: string,
  parentId: string,
) {
  return [
    "workspace-attachments",
    workspaceId,
    userId,
    parentType,
    parentId,
  ] as const;
}

/**
 * Creates temporary object URLs only for ready attachments visible to the
 * active session and revokes them on change/unmount.
 */
export function useWorkspaceAttachmentUrls(
  attachments: readonly AttachmentServerDTO[],
): ReadonlyMap<string, string> {
  const runtime = useApplicationRuntime();
  const [urls, setUrls] = React.useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const attachmentsRef = React.useRef(attachments);
  React.useEffect(() => {
    attachmentsRef.current = attachments;
  });
  const signature = attachments
    .filter((item) => item.state === "ready")
    .map((item) => `${item.id}:${item.state}:${item.updatedAt}`)
    .join("|");

  React.useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    async function load() {
      const ready = attachmentsRef.current.filter(
        (item) => item.state === "ready",
      );
      const pairs = await Promise.all(
        ready.map(async (item) => {
          try {
            const blob = await runtime.workspace.readAttachmentBytes(item.id);
            const url = URL.createObjectURL(blob);
            if (cancelled) {
              URL.revokeObjectURL(url);
              return null;
            }
            created.push(url);
            return [item.id, url] as const;
          } catch {
            return null;
          }
        }),
      );
      if (cancelled) return;
      const next = new Map<string, string>();
      for (const pair of pairs) {
        if (pair) next.set(pair[0], pair[1]);
      }
      setUrls(next);
    }
    void load();
    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [signature, runtime]);

  return urls;
}
