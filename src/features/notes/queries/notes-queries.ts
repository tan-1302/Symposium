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
import type { MutationOptions, UUID } from "@/domain/contracts";
import type {
  ArchiveNoteInput,
  CreateNoteInput,
  Note,
  NoteList,
  NoteListQuery,
  NoteSummary,
  UpdateNoteInput,
} from "@/domain/notes";
import type { AttachmentServerDTO } from "@/domain/workspace-attachments";
import type { Collection, CollectionList } from "@/domain/collections";
import {
  workspaceAttachmentsKey,
} from "@/features/workspace/queries/workspace-queries";

export const NOTES_PAGE_SIZE = 50;
export const NOTE_TAG_PAGE_SIZE = 100;
export const COLLECTIONS_PAGE_SIZE = 50;

export function notesListKey(
  workspaceId: string,
  userId: string,
  query: NoteListQuery,
) {
  return ["workspace", "notes", workspaceId, userId, query] as const;
}

export function noteKey(workspaceId: string, userId: string, id: UUID) {
  return ["workspace", "note", workspaceId, userId, id] as const;
}

export function noteAttachmentsKey(
  workspaceId: string,
  userId: string,
  noteId: UUID,
) {
  return workspaceAttachmentsKey(
    workspaceId,
    userId,
    "note",
    noteId,
  );
}

export function collectionsListKey(
  workspaceId: string,
  userId: string,
  status: string,
) {
  return ["workspace", "collections", workspaceId, userId, status] as const;
}

export async function invalidateNoteState(
  queryClient: QueryClient,
  workspaceId: string,
  userId: string,
  noteId?: UUID,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: ["workspace", "notes", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace", "note", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace-backlinks", "notes", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace", "activity", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace", "collections", workspaceId, userId],
    }),
    ...(noteId
      ? [
          queryClient.invalidateQueries({
            queryKey: noteAttachmentsKey(workspaceId, userId, noteId),
          }),
        ]
      : [queryClient.invalidateQueries({ queryKey: ["workspace-attachments"] })]),
  ]);
}

export function useNotesList(query: NoteListQuery) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<NoteList>({
    queryKey: notesListKey(session.workspaceId, session.userId, query),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.workspace.listNotes(query, signal);
    },
  });
}

export interface NotesListState {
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
 * Bounded offset pagination over the existing `listNotes` contract. Query
 * changes reset the infinite pages through the query key; merged pages are
 * deduplicated by canonical note UUID.
 */
export function useNotesInfiniteList(
  query: Omit<NoteListQuery, "limit" | "offset">,
  pageSize = NOTES_PAGE_SIZE,
): NotesListState {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const listQuery = React.useMemo<NoteListQuery>(
    () => ({ ...query, limit: pageSize }),
    [query, pageSize],
  );
  const result = useInfiniteQuery<
    NoteList,
    Error,
    InfiniteData<NoteList, number>,
    ReturnType<typeof notesListKey>,
    number
  >({
    queryKey: notesListKey(session.workspaceId, session.userId, listQuery),
    initialPageParam: 0,
    getNextPageParam: (lastPage, _allPages, lastPageParam) => {
      const next = lastPageParam + lastPage.items.length;
      return lastPage.items.length > 0 && next < lastPage.total
        ? next
        : undefined;
    },
    queryFn: async ({ signal, pageParam }) => {
      await runtime.initialize();
      return runtime.workspace.listNotes(
        { ...listQuery, offset: pageParam },
        signal,
      );
    },
  });

  const merged = React.useMemo(
    () => mergeNotePages(result.data?.pages ?? []),
    [result.data],
  );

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

/**
 * Builds the complete tag filter catalog from bounded pages of active and
 * archived notes instead of deriving options from only the first page.
 */
export function useAllNoteTags() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<string[]>({
    queryKey: [
      "workspace",
      "notes",
      session.workspaceId,
      session.userId,
      "tags",
    ] as const,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      const tags = new Set<string>();
      let offset = 0;
      for (;;) {
        const page = await runtime.workspace.listNotes(
          { status: "all", limit: NOTE_TAG_PAGE_SIZE, offset },
          signal,
        );
        for (const note of page.items) {
          for (const tag of note.tags) tags.add(tag);
        }
        offset += page.items.length;
        if (page.items.length === 0 || offset >= page.total) break;
      }
      return [...tags].sort((a, b) => a.localeCompare(b));
    },
  });
}

export function useNote(id: UUID, enabled = true) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<Note>({
    queryKey: noteKey(session.workspaceId, session.userId, id),
    enabled: enabled && id.length > 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.workspace.getNote(id, signal);
    },
  });
}

export function useCreateNote() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: {
      input: CreateNoteInput;
      idempotencyKey: string;
    }) => runtime.workspace.createNote(variables.input, {
      idempotencyKey: variables.idempotencyKey,
    }),
    onSuccess: (note) =>
      invalidateNoteState(
        queryClient,
        session.workspaceId,
        session.userId,
        note.id,
      ),
  });
}

export function useUpdateNote() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { id: UUID; input: UpdateNoteInput }) =>
      runtime.workspace.updateNote(variables.id, variables.input),
    onSuccess: (note) =>
      invalidateNoteState(
        queryClient,
        session.workspaceId,
        session.userId,
        note.id,
      ),
  });
}

export function collectionKey(
  workspaceId: string,
  userId: string,
  id: UUID,
) {
  return ["workspace", "collection", workspaceId, userId, id] as const;
}

export interface CollectionsListState {
  readonly items: CollectionList["items"];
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

function mergeCollectionPages(
  pages: readonly CollectionList[],
): { items: CollectionList["items"]; total: number } {
  const items = new Map<string, CollectionList["items"][number]>();
  for (const page of pages) {
    for (const collection of page.items) {
      if (!items.has(collection.id)) items.set(collection.id, collection);
    }
  }
  return {
    items: [...items.values()],
    total: pages[pages.length - 1]?.total ?? 0,
  };
}

export function useCollectionsList(status: "active" | "archived" | "all" = "all"): CollectionsListState {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const result = useInfiniteQuery<
    CollectionList,
    Error,
    InfiniteData<CollectionList, number>,
    ReturnType<typeof collectionsListKey>,
    number
  >({
    queryKey: collectionsListKey(session.workspaceId, session.userId, status),
    initialPageParam: 0,
    getNextPageParam: (lastPage, _allPages, lastPageParam) => {
      const next = lastPageParam + lastPage.items.length;
      return lastPage.items.length > 0 && next < lastPage.total
        ? next
        : undefined;
    },
    queryFn: async ({ signal, pageParam }) => {
      await runtime.initialize();
      return runtime.workspace.listCollections(
        { status, limit: COLLECTIONS_PAGE_SIZE, offset: pageParam },
        signal,
      );
    },
  });

  const merged = React.useMemo(
    () => mergeCollectionPages(result.data?.pages ?? []),
    [result.data],
  );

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

export function useCollection(id: UUID | null) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<Collection>({
    queryKey: id
      ? collectionKey(session.workspaceId, session.userId, id)
      : (["workspace", "collection", "none"] as const),
    enabled: id !== null,
    queryFn: async ({ signal }) => {
      if (!id) throw new Error("No collection requested.");
      await runtime.initialize();
      return runtime.workspace.getCollection(id, signal);
    },
  });
}

export function useInvalidateCollections() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["workspace", "collections", session.workspaceId, session.userId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["workspace", "collection", session.workspaceId, session.userId],
      }),
    ]);
}

export function useArchiveNote() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { id: UUID; input: ArchiveNoteInput }) =>
      runtime.workspace.archiveNote(variables.id, variables.input),
    onSuccess: (note) =>
      invalidateNoteState(
        queryClient,
        session.workspaceId,
        session.userId,
        note.id,
      ),
  });
}

export function useNoteAttachments(noteId: UUID, enabled = true) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<AttachmentServerDTO[]>({
    queryKey: noteAttachmentsKey(session.workspaceId, session.userId, noteId),
    enabled: enabled && noteId.length > 0,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.workspace.listAttachments(
        { type: "note", id: noteId },
        signal,
      );
    },
  });
}

export function useUploadNoteAttachment(noteId: UUID) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const parent = { type: "note" as const, id: noteId };
      const ticket = await runtime.workspace.createAttachmentUpload({
        parent,
        filename: file.name,
        mime: file.type as Parameters<
          typeof runtime.workspace.createAttachmentUpload
        >[0]["mime"],
        bytes: file.size,
      });
      try {
        await runtime.workspace.uploadAttachment(ticket, file);
        return await runtime.workspace.finalizeAttachment(ticket.attachment.id);
      } catch (error) {
        try {
          await runtime.workspace.failAttachment(ticket.attachment.id);
        } catch {
          // The intent may already be removed or failed.
        }
        throw error;
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: noteAttachmentsKey(session.workspaceId, session.userId, noteId),
      }),
  });
}

export function useRemoveNoteAttachment(noteId: UUID) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (attachmentId: UUID) => {
      await runtime.workspace.removeAttachment(attachmentId);
      await runtime.workspace.cleanupAttachments(100);
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: noteAttachmentsKey(session.workspaceId, session.userId, noteId),
      }),
  });
}

export function useCreateNoteMutationKey() {
  return (): MutationOptions => ({ idempotencyKey: crypto.randomUUID() });
}
