/**
 * PostgreSQL-backed `GraphManagementRepository`.
 *
 * Every operation is a narrow `graph_api` RPC executed with the user-scoped
 * Supabase client (verified session JWT). The database derives the actor from
 * `auth.uid()`, enforces workspace membership and performs version checks,
 * idempotency and archival inside one transaction; this class only validates
 * input/output against the shared contracts and translates SQLSTATEs into the
 * documented `SymposiumError` taxonomy.
 *
 * Server-only: never import this module into a browser bundle.
 */
import { createHash } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";

import type {
  GraphManagementRepository,
  GraphQuery,
} from "@/application/ports/graph-repository";
import {
  parseContract,
  SymposiumError,
  type MutationOptions,
  type UUID,
  type VersionedDeleteOptions,
} from "@/domain/contracts";
import {
  archivePreviewSchema,
  archiveResultSchema,
  connectionSchema,
  createConnectionInputSchema,
  createObservationInputSchema,
  graphLayoutSchema,
  graphSnapshotSchema,
  knowledgeSearchQuerySchema,
  knowledgeSearchResultSchema,
  layoutPatchInputSchema,
  observationSchema,
  updateConnectionInputSchema,
  updateObservationInputSchema,
  type ArchivePreview,
  type ArchiveResult,
  type Connection,
  type CreateConnectionInput,
  type CreateObservationInput,
  type GraphLayout,
  type GraphSnapshot,
  type GraphViewKey,
  type KnowledgeSearchQuery,
  type KnowledgeSearchResult,
  type LayoutPatchInput,
  type Observation,
  type UpdateConnectionInput,
  type UpdateObservationInput,
} from "@/domain/graph";
import { assertServerOnly } from "@/server/config";
import { toSymposiumError } from "@/server/database/errors";

export interface PostgresGraphRepositoryOptions {
  /** User-scoped Supabase client carrying the verified session JWT. */
  readonly supabase: SupabaseClient;
  /** Authorized workspace derived from the server session context. */
  readonly workspaceId: UUID;
}

type ArchiveEntityType = "observation" | "connection";

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Deterministic request fingerprint for idempotent creation. */
export function requestHash(payload: unknown): string {
  return createHash("sha256").update(canonicalJson(payload)).digest("hex");
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new SymposiumError("transient", "The request was cancelled.");
  }
}

export class PostgresGraphRepository implements GraphManagementRepository {
  constructor(private readonly options: PostgresGraphRepositoryOptions) {}

  private async call<T>(
    name: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
    label: string,
  ): Promise<T> {
    assertServerOnly("PostgresGraphRepository");
    const { data, error } = await this.options.supabase
      .schema("graph_api")
      .rpc(name, args);

    if (error) throw toSymposiumError(error);
    if (data === null || data === undefined) {
      throw new SymposiumError("not_found", "The requested record was not found.");
    }
    return parseContract(schema, data, label);
  }

  async getGraph(
    query: GraphQuery = {},
    signal?: AbortSignal,
  ): Promise<GraphSnapshot> {
    abortIfNeeded(signal);
    return this.call(
      "get_graph_snapshot",
      {
        p_workspace_id: this.options.workspaceId,
        p_view_key: query.viewKey ?? "canvas",
      },
      graphSnapshotSchema,
      "graph snapshot",
    );
  }

  async getObservation(id: UUID, signal?: AbortSignal): Promise<Observation> {
    abortIfNeeded(signal);
    return this.call(
      "get_observation",
      { p_workspace_id: this.options.workspaceId, p_observation_id: id },
      observationSchema,
      "observation",
    );
  }

  async getConnection(id: UUID, signal?: AbortSignal): Promise<Connection> {
    abortIfNeeded(signal);
    return this.call(
      "get_connection",
      { p_workspace_id: this.options.workspaceId, p_connection_id: id },
      connectionSchema,
      "relationship",
    );
  }

  async getLayout(
    viewKey: GraphViewKey,
    signal?: AbortSignal,
  ): Promise<GraphLayout> {
    abortIfNeeded(signal);
    return this.call(
      "get_layout",
      { p_workspace_id: this.options.workspaceId, p_view_key: viewKey },
      graphLayoutSchema,
      "graph layout",
    );
  }

  async patchLayout(
    viewKey: GraphViewKey,
    input: LayoutPatchInput,
    signal?: AbortSignal,
  ): Promise<GraphLayout> {
    abortIfNeeded(signal);
    const parsed = parseContract(layoutPatchInputSchema, input, "layout patch");
    const args: Record<string, unknown> = {
      p_workspace_id: this.options.workspaceId,
      p_view_key: viewKey,
      p_expected_version: parsed.expectedVersion,
      p_positions: parsed.positions,
    };
    if (parsed.viewport !== undefined) args.p_viewport = parsed.viewport;

    return this.call("patch_layout", args, graphLayoutSchema, "graph layout");
  }

  async createObservation(
    input: CreateObservationInput,
    options: MutationOptions,
  ): Promise<Observation> {
    const parsed = parseContract(
      createObservationInputSchema,
      input,
      "observation input",
    );
    return this.call(
      "create_observation",
      {
        p_workspace_id: this.options.workspaceId,
        p_input: parsed,
        p_request_hash: requestHash({ operation: "create:observation", parsed }),
        p_idempotency_key: options.idempotencyKey,
      },
      observationSchema,
      "observation",
    );
  }

  async createConnection(
    input: CreateConnectionInput,
    options: MutationOptions,
  ): Promise<Connection> {
    const parsed = parseContract(
      createConnectionInputSchema,
      input,
      "relationship input",
    );
    return this.call(
      "create_connection",
      {
        p_workspace_id: this.options.workspaceId,
        p_input: parsed,
        p_request_hash: requestHash({ operation: "create:connection", parsed }),
        p_idempotency_key: options.idempotencyKey,
      },
      connectionSchema,
      "relationship",
    );
  }

  async updateObservation(
    id: UUID,
    input: UpdateObservationInput,
    signal?: AbortSignal,
  ): Promise<Observation> {
    abortIfNeeded(signal);
    const parsed = parseContract(
      updateObservationInputSchema,
      input,
      "observation update",
    );
    return this.call(
      "update_observation",
      {
        p_workspace_id: this.options.workspaceId,
        p_observation_id: id,
        p_input: parsed,
      },
      observationSchema,
      "observation",
    );
  }

  async updateConnection(
    id: UUID,
    input: UpdateConnectionInput,
    signal?: AbortSignal,
  ): Promise<Connection> {
    abortIfNeeded(signal);
    const parsed = parseContract(
      updateConnectionInputSchema,
      input,
      "relationship update",
    );
    return this.call(
      "update_connection",
      {
        p_workspace_id: this.options.workspaceId,
        p_connection_id: id,
        p_input: parsed,
      },
      connectionSchema,
      "relationship",
    );
  }

  previewObservationArchive(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ArchivePreview> {
    abortIfNeeded(signal);
    return this.previewArchive("observation", id);
  }

  previewConnectionArchive(
    id: UUID,
    signal?: AbortSignal,
  ): Promise<ArchivePreview> {
    abortIfNeeded(signal);
    return this.previewArchive("connection", id);
  }

  private previewArchive(
    entityType: ArchiveEntityType,
    id: UUID,
  ): Promise<ArchivePreview> {
    return this.call(
      "preview_archive",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityType,
        p_entity_id: id,
      },
      archivePreviewSchema,
      "archive preview",
    );
  }

  archiveObservation(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult> {
    return this.archive("observation", id, options);
  }

  archiveConnection(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult> {
    return this.archive("connection", id, options);
  }

  private archive(
    entityType: ArchiveEntityType,
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult> {
    const args: Record<string, unknown> = {
      p_workspace_id: this.options.workspaceId,
      p_expected_version: options.expectedVersion,
    };
    if (entityType === "observation") args.p_observation_id = id;
    else args.p_connection_id = id;

    return this.call(
      entityType === "observation"
        ? "archive_observation"
        : "archive_connection",
      args,
      archiveResultSchema,
      "archive result",
    );
  }

  async search(
    query: KnowledgeSearchQuery,
    signal?: AbortSignal,
  ): Promise<KnowledgeSearchResult[]> {
    abortIfNeeded(signal);
    const parsed = parseContract(knowledgeSearchQuerySchema, query, "search query");
    return this.call(
      "search_knowledge",
      { p_workspace_id: this.options.workspaceId, p_text: parsed.text },
      knowledgeSearchResultSchema.array(),
      "search results",
    );
  }


}

