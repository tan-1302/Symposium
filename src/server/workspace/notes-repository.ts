/**
 * PostgreSQL-backed notes repository (BE-05). Scoped to one verified workspace;
 * actor identity comes from the verified Supabase session (`auth.uid()`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  NoteListOptions,
  NotesRepository,
} from "@/application/ports/workspace-repositories";
import type { MutationOptions, UUID } from "@/domain/contracts";
import {
  noteListSchema,
  noteSchema,
  type ArchiveNoteInput,
  type CreateNoteInput,
  type Note,
  type NoteList,
  type UpdateNoteInput,
} from "@/domain/notes";
import { requestHash } from "@/server/graph/postgres-graph-repository";

import { abortIfNeeded, callWorkspaceRpc } from "./rpc";

export interface WorkspaceRepositoryOptions {
  readonly supabase: SupabaseClient;
  readonly workspaceId: UUID;
  /**
   * Verified server-side actor id derived from the authenticated session
   * (`AuthorizedRequestContext.userId`). Never read from client input. Used
   * only for service-role RPCs whose verification results must not be
   * forgeable by an authenticated browser caller (BE-05-R1).
   */
  readonly userId: UUID;
}

export function compactQuery(query: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export class PostgresNotesRepository implements NotesRepository {
  constructor(private readonly options: WorkspaceRepositoryOptions) {}

  async list(query: NoteListOptions = {}, signal?: AbortSignal): Promise<NoteList> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "list_notes",
      { p_workspace_id: this.options.workspaceId, p_query: compactQuery(query) },
      noteListSchema,
      "notes",
    );
  }

  async get(id: UUID, signal?: AbortSignal): Promise<Note> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(this.options.supabase, "get_note", { p_note_id: id }, noteSchema, "note");
  }

  async create(input: CreateNoteInput, options: MutationOptions): Promise<Note> {
    return callWorkspaceRpc(
      this.options.supabase,
      "create_note",
      {
        p_workspace_id: this.options.workspaceId,
        p_input: input,
        p_request_hash: requestHash({
          operation: "create:note",
          workspaceId: this.options.workspaceId,
          input,
        }),
        p_idempotency_key: options.idempotencyKey,
      },
      noteSchema,
      "note",
    );
  }

  async update(id: UUID, input: UpdateNoteInput): Promise<Note> {
    return callWorkspaceRpc(
      this.options.supabase,
      "update_note",
      { p_note_id: id, p_expected_version: input.expectedVersion, p_input: input },
      noteSchema,
      "note",
    );
  }

  async archive(id: UUID, input: ArchiveNoteInput): Promise<Note> {
    return callWorkspaceRpc(
      this.options.supabase,
      "archive_note",
      { p_note_id: id, p_expected_version: input.expectedVersion },
      noteSchema,
      "note",
    );
  }
}
