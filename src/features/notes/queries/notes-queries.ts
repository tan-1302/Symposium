"use client";

import * as React from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { traverseConsistentList } from "@/application/services/list-consistency";
import type { MutationOptions, UUID } from "@/domain/contracts";
import type {
  ArchiveNoteInput,
  CreateNoteInput,
  DeleteNoteInput,
  Note,
  NoteList,
  NoteListQuery,
  NoteSummary,
  UpdateNoteInput,
} from "@/domain/notes";
import { noteDraftStorageKey } from "@/features/notes/notes-model";
import type { AttachmentServerDTO } from "@/domain/workspace-attachments";
import type { Collection, CollectionList } from "@/domain/collections";
import {
  workspaceAttachmentsKey,
} from "@/features/workspace/queries/workspace-queries";
import {
  useConsistentInfiniteList,
  type ConsistentInfiniteListState,
} from "@/features/workspace/queries/use-consistent-infinite-list";
import { broadcastWorkspaceMutation } from "@/features/workspace/queries/workspace-mutation-sync";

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
    queryClient.resetQueries({
      queryKey: ["workspace", "notes", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace", "note", workspaceId, userId],
    }),
    queryClient.resetQueries({
      queryKey: ["workspace-backlinks", "notes", workspaceId, userId],
    }),
    queryClient.invalidateQueries({
      queryKey: ["workspace", "activity", workspaceId, userId],
    }),
    queryClient.resetQueries({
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
  broadcastWorkspaceMutation({ workspaceId, userId }, ["notes"]);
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

export type NotesListState = ConsistentInfiniteListState<NoteSummary>;

/**
 * Bounded offset pagination over the existing `listNotes` contract with
 * per-continuation head/total snapshot validation and bounded auto-recovery.
 * Query changes reset pages through the query key; merged pages are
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
  const queryKey = React.useMemo(
    () =>
      notesListKey(session.workspaceId, session.userId, listQuery),
    [session.workspaceId, session.userId, listQuery],
  );
  return useConsistentInfiniteList<NoteSummary, NoteList>({
    queryKey,
    pageSize,
    prepare: () => runtime.initialize(),
    fetchPage: (offset, limit, signal) =>
      runtime.workspace.listNotes({ ...listQuery, limit, offset }, signal),
  });
}

/**
 * Builds the complete tag filter catalog from snapshot-validated bounded
 * pages of active and archived notes instead of only the first page.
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
      const traversal = await traverseConsistentList<
        NoteSummary,
        NoteList,
        Set<string>
      >({
        pageSize: NOTE_TAG_PAGE_SIZE,
        signal,
        maxAttempts: 2,
        fetchPage: (offset, limit, pageSignal) =>
          runtime.workspace.listNotes(
            { status: "all", limit, offset },
            pageSignal ?? signal,
          ),
        createResult: () => new Set<string>(),
        visitPage: (tags, items) => {
          for (const note of items) {
            for (const tag of note.tags) tags.add(tag);
          }
        },
      });
      return [...traversal.value].sort((a, b) => a.localeCompare(b));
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

export type CollectionsListState = ConsistentInfiniteListState<
  CollectionList["items"][number]
>;

export function useCollectionsList(
  status: "active" | "archived" | "all" = "all",
): CollectionsListState {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryKey = React.useMemo(
    () =>
      collectionsListKey(session.workspaceId, session.userId, status),
    [session.workspaceId, session.userId, status],
  );
  return useConsistentInfiniteList<
    CollectionList["items"][number],
    CollectionList
  >({
    queryKey,
    pageSize: COLLECTIONS_PAGE_SIZE,
    prepare: () => runtime.initialize(),
    fetchPage: (offset, limit, signal) =>
      runtime.workspace.listCollections(
        { status, limit, offset },
        signal,
      ),
  });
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
  return async () => {
    await Promise.all([
      queryClient.resetQueries({
        queryKey: ["workspace", "collections", session.workspaceId, session.userId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["workspace", "collection", session.workspaceId, session.userId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["account", "stats", session.workspaceId, session.userId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["account", "activity", session.workspaceId, session.userId],
      }),
    ]);
    broadcastWorkspaceMutation(session, ["collections"]);
  };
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

/**
 * Permanent note deletion (demo adapters only). Clears the local draft,
 * removes the deleted note/attachment query entries and invalidates every
 * list, backlink and activity surface. In API mode the workspace service
 * rejects with an explicit unsupported error; nothing is archived instead.
 */
export function useDeleteNote() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { id: UUID; input: DeleteNoteInput }) =>
      runtime.workspace.deleteNote(variables.id, variables.input),
    onSuccess: async (_result, variables) => {
      try {
        window.localStorage.removeItem(
          noteDraftStorageKey(session.workspaceId, session.userId, variables.id),
        );
      } catch {
        // Draft cleanup is best-effort; storage may be unavailable.
      }
      queryClient.removeQueries({
        queryKey: noteKey(session.workspaceId, session.userId, variables.id),
      });
      queryClient.removeQueries({
        queryKey: noteAttachmentsKey(
          session.workspaceId,
          session.userId,
          variables.id,
        ),
      });
      await invalidateNoteState(
        queryClient,
        session.workspaceId,
        session.userId,
        variables.id,
      );
    },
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
