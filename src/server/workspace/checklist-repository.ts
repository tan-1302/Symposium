/**
 * PostgreSQL-backed checklist and task repository (BE-05).
 */
import type {
  ChecklistListQuery,
  ChecklistRepository,
} from "@/application/ports/workspace-repositories";
import type { MutationOptions, UUID } from "@/domain/contracts";
import {
  checklistItemSchema,
  checklistItemBacklinkListSchema,
  checklistListSchema,
  checklistSchema,
  type Checklist,
  type ChecklistItem,
  type ChecklistItemBacklinkList,
  type ChecklistItemBacklinkQuery,
  type ChecklistList,
  type CreateChecklistInput,
  type CreateChecklistItemInput,
  type ReorderChecklistItemsInput,
  type UpdateChecklistInput,
  type UpdateChecklistItemInput,
} from "@/domain/checklist";
import { requestHash } from "@/server/graph/postgres-graph-repository";

import { compactQuery, type WorkspaceRepositoryOptions } from "./notes-repository";
import { abortIfNeeded, callWorkspaceRpc } from "./rpc";

const checklistSummarySchema = checklistListSchema.shape.items.element;

export class PostgresChecklistRepository implements ChecklistRepository {
  constructor(private readonly options: WorkspaceRepositoryOptions) {}

  async list(query: ChecklistListQuery = {}, signal?: AbortSignal): Promise<ChecklistList> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "list_checklists",
      { p_workspace_id: this.options.workspaceId, p_query: compactQuery(query) },
      checklistListSchema,
      "checklists",
    );
  }

  async get(id: UUID, signal?: AbortSignal): Promise<Checklist> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "get_checklist",
      { p_checklist_id: id },
      checklistSchema,
      "checklist",
    );
  }

  async create(
    input: CreateChecklistInput,
    options: MutationOptions,
  ): Promise<ChecklistList["items"][number]> {
    return callWorkspaceRpc(
      this.options.supabase,
      "create_checklist",
      {
        p_workspace_id: this.options.workspaceId,
        p_input: input,
        p_request_hash: requestHash({
          operation: "create:checklist",
          workspaceId: this.options.workspaceId,
          input,
        }),
        p_idempotency_key: options.idempotencyKey,
      },
      checklistSummarySchema,
      "checklist",
    );
  }

  async update(id: UUID, input: UpdateChecklistInput): Promise<ChecklistList["items"][number]> {
    return callWorkspaceRpc(
      this.options.supabase,
      "update_checklist",
      { p_checklist_id: id, p_expected_version: input.expectedVersion, p_input: input },
      checklistSummarySchema,
      "checklist",
    );
  }

  async archive(id: UUID, expectedVersion: number): Promise<ChecklistList["items"][number]> {
    return callWorkspaceRpc(
      this.options.supabase,
      "archive_checklist",
      { p_checklist_id: id, p_expected_version: expectedVersion },
      checklistSummarySchema,
      "checklist",
    );
  }

  async createItem(
    checklistId: UUID,
    input: CreateChecklistItemInput,
    options: MutationOptions,
  ): Promise<ChecklistItem> {
    return callWorkspaceRpc(
      this.options.supabase,
      "create_checklist_item",
      {
        p_checklist_id: checklistId,
        p_input: input,
        p_request_hash: requestHash({
          operation: "create:checklist-item",
          workspaceId: this.options.workspaceId,
          checklistId,
          input,
        }),
        p_idempotency_key: options.idempotencyKey,
      },
      checklistItemSchema,
      "task",
    );
  }

  async updateItem(id: UUID, input: UpdateChecklistItemInput): Promise<ChecklistItem> {
    return callWorkspaceRpc(
      this.options.supabase,
      "update_checklist_item",
      { p_item_id: id, p_expected_version: input.expectedVersion, p_input: input },
      checklistItemSchema,
      "task",
    );
  }

  async archiveItem(id: UUID, expectedVersion: number): Promise<ChecklistItem> {
    return callWorkspaceRpc(
      this.options.supabase,
      "archive_checklist_item",
      { p_item_id: id, p_expected_version: expectedVersion },
      checklistItemSchema,
      "task",
    );
  }

  async reorder(checklistId: UUID, input: ReorderChecklistItemsInput): Promise<Checklist> {
    return callWorkspaceRpc(
      this.options.supabase,
      "reorder_checklist_items",
      {
        p_checklist_id: checklistId,
        p_expected_version: input.expectedVersion,
        p_item_ids: input.itemIds,
      },
      checklistSchema,
      "checklist",
    );
  }

  async listItemBacklinkPage(
    query: ChecklistItemBacklinkQuery,
    signal?: AbortSignal,
  ): Promise<ChecklistItemBacklinkList> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "list_checklist_item_backlinks",
      {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: query.entityType,
        p_entity_id: query.entityId,
        p_limit: query.limit,
        p_offset: query.offset,
      },
      checklistItemBacklinkListSchema,
      "checklist_item_backlinks",
    );
  }
}
