/**
 * PostgreSQL-backed learning projections, reveal authorization and source
 * management (BE-04).
 *
 * Stage 2 content is only ever returned by the database after an explicit,
 * per-user, per-revision reveal record exists; the locked projection contains no
 * Stage 2 document and no post-reveal sources.
 *
 * Server-only: never import this module into a browser bundle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { LearningRepository } from "@/application/ports/learning-repository";
import {
  parseContract,
  type EntityRef,
  type UUID,
} from "@/domain/contracts";
import {
  learningSchema,
  revisionSummarySchema,
  type Learning,
  type RevisionSummary,
} from "@/domain/research";
import {
  createSourceInputSchema,
  linkSourceInputSchema,
  sourceLinkSchema,
  sourceRecordSchema,
  sourceUnlinkResultSchema,
  type CreateSourceInput,
  type LinkSourceInput,
  type SourceLink,
  type SourceRecord,
} from "@/domain/research-sources";

import { abortIfNeeded, callResearchRpc } from "./rpc";

export interface PostgresLearningOptions {
  readonly supabase: SupabaseClient;
  readonly workspaceId: UUID;
}

export class PostgresLearningRepository implements LearningRepository {
  constructor(private readonly options: PostgresLearningOptions) {}

  async getLearning(entityRef: EntityRef, signal?: AbortSignal): Promise<Learning> {
    abortIfNeeded(signal);
    return callResearchRpc(
      this.options.supabase,
      "get_learning",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
      },
      learningSchema,
      "learning projection",
    );
  }

  async reveal(
    entityRef: EntityRef,
    revisionId: UUID,
    signal?: AbortSignal,
  ): Promise<Learning> {
    abortIfNeeded(signal);
    return callResearchRpc(
      this.options.supabase,
      "reveal_learning",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
        p_revision_id: revisionId,
      },
      learningSchema,
      "learning projection",
    );
  }

  async listRevisions(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<RevisionSummary[]> {
    abortIfNeeded(signal);
    return callResearchRpc(
      this.options.supabase,
      "list_research_revisions",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
      },
      revisionSummarySchema.array(),
      "revision list",
    );
  }

  /** Revision-pinned projection with that revision's own reveal state. */
  async getRevisionLearning(
    entityRef: EntityRef,
    revisionId: UUID,
    signal?: AbortSignal,
  ): Promise<Learning> {
    abortIfNeeded(signal);
    return callResearchRpc(
      this.options.supabase,
      "get_learning_revision",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
        p_revision_id: revisionId,
      },
      learningSchema,
      "revision projection",
    );
  }
}

/** Manual workspace source management (create, list, link, unlink). */
export class PostgresSourceService {
  constructor(private readonly options: PostgresLearningOptions) {}

  async list(signal?: AbortSignal): Promise<SourceRecord[]> {
    abortIfNeeded(signal);
    return callResearchRpc(
      this.options.supabase,
      "list_sources",
      { p_workspace_id: this.options.workspaceId },
      sourceRecordSchema.array(),
      "sources",
    );
  }

  async create(input: CreateSourceInput): Promise<SourceRecord> {
    const parsed = parseContract(createSourceInputSchema, input, "source input");
    return callResearchRpc(
      this.options.supabase,
      "create_source",
      { p_workspace_id: this.options.workspaceId, p_input: parsed },
      sourceRecordSchema,
      "source",
    );
  }

  async link(entityRef: EntityRef, input: LinkSourceInput): Promise<SourceLink> {
    const parsed = parseContract(linkSourceInputSchema, input, "source link");
    return callResearchRpc(
      this.options.supabase,
      "link_source",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
        p_input: parsed,
      },
      sourceLinkSchema,
      "source link",
    );
  }

  async unlink(entityRef: EntityRef, linkId: UUID): Promise<void> {
    await callResearchRpc(
      this.options.supabase,
      "unlink_source",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
        p_link_id: linkId,
      },
      sourceUnlinkResultSchema,
      "source unlink",
    );
  }
}

