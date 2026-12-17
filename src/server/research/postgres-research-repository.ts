/**
 * PostgreSQL-backed personal research entries (`ResearchRepository`, BE-04).
 *
 * Idempotent creation, optimistic-concurrency edits and versioned deletion are
 * enforced inside the database; this class only validates against the shared
 * contracts and maps SQLSTATEs to the documented `SymposiumError` taxonomy.
 *
 * Server-only: never import this module into a browser bundle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { ResearchRepository } from "@/application/ports/research-repository";
import {
  uuidSchema,
  type EntityRef,
  type MutationOptions,
  type UUID,
  type VersionedDeleteOptions,
} from "@/domain/contracts";
import {
  researchEntrySchema,
  type CreateResearchEntryInput,
  type ResearchEntry,
  type UpdateResearchEntryInput,
} from "@/domain/research";
import { requestHash } from "@/server/graph/postgres-graph-repository";

import { abortIfNeeded, callResearchRpc } from "./rpc";

const deleteResultSchema = z
  .object({ id: uuidSchema, deleted: z.literal(true) })
  .strict();

export interface PostgresResearchOptions {
  readonly supabase: SupabaseClient;
  readonly workspaceId: UUID;
}

export class PostgresResearchRepository implements ResearchRepository {
  constructor(private readonly options: PostgresResearchOptions) {}

  async listEntries(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntry[]> {
    abortIfNeeded(signal);
    return callResearchRpc(
      this.options.supabase,
      "list_research_entries",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
      },
      researchEntrySchema.array(),
      "research entries",
    );
  }

  async createEntry(
    input: CreateResearchEntryInput,
    options: MutationOptions,
  ): Promise<ResearchEntry> {
    return callResearchRpc(
      this.options.supabase,
      "create_research_entry",
      {
        p_workspace_id: this.options.workspaceId,
        p_input: input,
        p_request_hash: requestHash({ operation: "create:research", input }),
        p_idempotency_key: options.idempotencyKey,
      },
      researchEntrySchema,
      "research entry",
    );
  }

  async updateEntry(
    id: UUID,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry> {
    abortIfNeeded(signal);
    return callResearchRpc(
      this.options.supabase,
      "update_research_entry",
      {
        p_entry_id: id,
        p_expected_version: input.expectedVersion,
        p_input: input,
      },
      researchEntrySchema,
      "research entry",
    );
  }

  async deleteEntry(id: UUID, options: VersionedDeleteOptions): Promise<void> {
    const idempotencyKey = options.idempotencyKey ?? crypto.randomUUID();
    await callResearchRpc(
      this.options.supabase,
      "delete_research_entry",
      {
        p_entry_id: id,
        p_expected_version: options.expectedVersion,
        p_idempotency_key: idempotencyKey,
        p_request_hash: requestHash({
          operation: "delete:research",
          id,
          expectedVersion: options.expectedVersion,
        }),
      },
      deleteResultSchema,
      "research delete",
    );
  }
}
