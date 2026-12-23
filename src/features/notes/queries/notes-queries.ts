"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { MutationOptions, UUID } from "@/domain/contracts";
import type {
  ArchiveNoteInput,
  CreateNoteInput,
  Note,
  NoteList,
  NoteListQuery,
  UpdateNoteInput,
} from "@/domain/notes";
import type { AttachmentServerDTO } from "@/domain/workspace-attachments";
import type { Collection, CollectionList } from "@/domain/collections";
import {
  workspaceAttachmentsKey,
} from "@/features/workspace/queries/workspace-queries";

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

export function useCollectionsList(status: "active" | "archived" | "all" = "all") {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<CollectionList>({
    queryKey: collectionsListKey(session.workspaceId, session.userId, status),
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.workspace.listCollections(
        { status, limit: 100 },
        signal,
      );
    },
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
