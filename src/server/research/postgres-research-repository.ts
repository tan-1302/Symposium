/**
 * PostgreSQL-backed personal research entries (`ResearchRepository`, BE-04).
 *
 * Idempotent creation, optimistic-concurrency edits and versioned deletion are
 * enforced inside the database; this class only validates against the shared
 * contracts and maps SQLSTATEs to the documented `SymposiumError` taxonomy.
 * `listEntriesWithStatus` and `resolveCreateEntry` implement the additive FE-04
 * recovery/list contracts (`ResearchEntryList`, `ResearchCreationResolution`)
 * on top of the read-only `research_api` RPC surface.
 *
 * Server-only: never import this module into a browser bundle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { ResearchRepository } from "@/application/ports/research-repository";
import {
  idempotencyKeySchema,
  parseContract,
  uuidSchema,
  type EntityRef,
  type MutationOptions,
  type UUID,
  type VersionedDeleteOptions,
} from "@/domain/contracts";
import { parseRichDoc } from "@/domain/content";
import {
  researchEntrySchema,
  researchEntryTypeSchema,
  type CreateResearchEntryInput,
  type ResearchCreationResolution,
  type ResearchEntry,
  type ResearchEntryList,
  type ResearchEntryUnavailable,
  type UpdateResearchEntryInput,
} from "@/domain/research";
import { requestHash } from "@/server/graph/postgres-graph-repository";

import { abortIfNeeded, callResearchRpc } from "./rpc";

const deleteResultSchema = z
  .object({ id: uuidSchema, deleted: z.literal(true) })
  .strict();

/** RPC envelope for `research_api.resolve_research_creation` (BE-04). */
const researchCreationResolutionRpcSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unused") }).strict(),
  z
    .object({
      status: z.literal("created"),
      entryId: uuidSchema,
      entry: z.unknown(),
    })
    .strict(),
  z.object({ status: z.literal("missing"), entryId: uuidSchema }).strict(),
]);

/** Fixed, content-free descriptors shared with the IndexedDB adapter contract. */
const UNAVAILABLE_UNSUPPORTED_DOCUMENT_MESSAGE =
  "This research entry uses a document version or structure this workspace cannot safely display. Its original stored content was left unchanged.";
const UNAVAILABLE_INVALID_RECORD_MESSAGE =
  "This stored research entry could not be validated and was left unchanged in storage.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Classifies one raw `list_research_entries` item: a valid entry is returned,
 * a malformed row becomes a safe `unavailable` descriptor (never exposing raw
 * content or parser details), and a row without a usable UUID id is ignored.
 * Mirrors `toDtoResult`/`toUnavailable` in the IndexedDB adapter.
 */
function classifyResearchItem(
  item: unknown,
  fallbackRef: EntityRef,
): { entry: ResearchEntry } | { unavailable: ResearchEntryUnavailable } | null {
  const parsed = researchEntrySchema.safeParse(item);
  if (parsed.success) return { entry: parsed.data };
  if (!isRecord(item)) return null;

  const id = typeof item.id === "string" ? uuidSchema.safeParse(item.id) : null;
  if (!id?.success) return null;

  const type =
    typeof item.type === "string"
      ? researchEntryTypeSchema.safeParse(item.type)
      : null;
  const typeValid = type?.success === true;

  let contentSupported = false;
  try {
    parseRichDoc(item.content);
    contentSupported = true;
  } catch {
    contentSupported = false;
  }

  const entity = isRecord(item.entityRef) ? item.entityRef : null;
  const entityType = entity?.type;
  const entityId = entity?.id;
  const entityRef: EntityRef =
    (entityType === "observation" || entityType === "connection") &&
    typeof entityId === "string" &&
    entityId === fallbackRef.id
      ? { type: entityType, id: entityId }
      : fallbackRef;

  const version =
    typeof item.version === "number" &&
    Number.isInteger(item.version) &&
    item.version > 0
      ? item.version
      : null;

  const reason =
    !contentSupported && typeValid ? "unsupported_document" : "invalid_record";

  return {
    unavailable: {
      id: id.data,
      entityRef,
      type: typeValid ? type.data : null,
      version,
      reason,
      message:
        reason === "unsupported_document"
          ? UNAVAILABLE_UNSUPPORTED_DOCUMENT_MESSAGE
          : UNAVAILABLE_INVALID_RECORD_MESSAGE,
    },
  };
}

export interface PostgresResearchOptions {
  readonly supabase: SupabaseClient;
  readonly workspaceId: UUID;
}

export class PostgresResearchRepository implements ResearchRepository {
  constructor(private readonly options: PostgresResearchOptions) {}

  async listEntriesWithStatus(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntryList> {
    abortIfNeeded(signal);
    const items = await callResearchRpc(
      this.options.supabase,
      "list_research_entries",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityRef.type,
        p_entity_id: entityRef.id,
      },
      z.array(z.unknown()),
      "research entries",
    );

    const entries: ResearchEntry[] = [];
    const unavailable: ResearchEntryUnavailable[] = [];
    for (const item of items) {
      const classified = classifyResearchItem(item, entityRef);
      if (!classified) continue;
      if ("entry" in classified) entries.push(classified.entry);
      else unavailable.push(classified.unavailable);
    }

    entries.sort((a, b) => {
      const byUpdated = b.updatedAt.localeCompare(a.updatedAt);
      return byUpdated !== 0 ? byUpdated : a.id.localeCompare(b.id);
    });
    unavailable.sort((a, b) => a.id.localeCompare(b.id));
    return { entries, unavailable };
  }

  async listEntries(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntry[]> {
    const result = await this.listEntriesWithStatus(entityRef, signal);
    return result.entries;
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

  async resolveCreateEntry(
    idempotencyKey: string,
  ): Promise<ResearchCreationResolution> {
    const parsedKey = parseContract(
      idempotencyKeySchema,
      idempotencyKey,
      "idempotency key",
    );
    const resolution = await callResearchRpc(
      this.options.supabase,
      "resolve_research_creation",
      {
        p_workspace_id: this.options.workspaceId,
        p_idempotency_key: parsedKey,
      },
      researchCreationResolutionRpcSchema,
      "research creation resolution",
    );
    if (resolution.status !== "created") return resolution;
    const parsed = researchEntrySchema.safeParse(resolution.entry);
    if (!parsed.success) {
      return { status: "unavailable", entryId: resolution.entryId };
    }
    return { status: "created", entry: parsed.data };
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
