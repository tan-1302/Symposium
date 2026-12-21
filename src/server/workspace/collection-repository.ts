/**
 * PostgreSQL-backed collection and activity repositories (BE-05).
 */
import type {
  ActivityRepository,
  CollectionListQuery,
  CollectionRepository,
} from "@/application/ports/workspace-repositories";
import type { MutationOptions, UUID } from "@/domain/contracts";
import {
  activityListSchema,
  collectionListSchema,
  collectionSchema,
  type ActivityList,
  type Collection,
  type CollectionList,
  type CreateCollectionInput,
  type SetCollectionMembersInput,
  type UpdateCollectionInput,
} from "@/domain/collections";
import { requestHash } from "@/server/graph/postgres-graph-repository";

import { compactQuery, type WorkspaceRepositoryOptions } from "./notes-repository";
import { abortIfNeeded, callWorkspaceRpc } from "./rpc";

export class PostgresCollectionRepository implements CollectionRepository {
  constructor(private readonly options: WorkspaceRepositoryOptions) {}

  async list(query: CollectionListQuery = {}, signal?: AbortSignal): Promise<CollectionList> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "list_collections",
      { p_workspace_id: this.options.workspaceId, p_query: compactQuery(query) },
      collectionListSchema,
      "collections",
    );
  }

  async get(id: UUID, signal?: AbortSignal): Promise<Collection> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "get_collection",
      { p_collection_id: id },
      collectionSchema,
      "collection",
    );
  }

  async create(input: CreateCollectionInput, options: MutationOptions): Promise<Collection> {
    return callWorkspaceRpc(
      this.options.supabase,
      "create_collection",
      {
        p_workspace_id: this.options.workspaceId,
        p_input: input,
        p_request_hash: requestHash({
          operation: "create:collection",
          workspaceId: this.options.workspaceId,
          input,
        }),
        p_idempotency_key: options.idempotencyKey,
      },
      collectionSchema,
      "collection",
    );
  }

  async update(id: UUID, input: UpdateCollectionInput): Promise<Collection> {
    return callWorkspaceRpc(
      this.options.supabase,
      "update_collection",
      { p_collection_id: id, p_expected_version: input.expectedVersion, p_input: input },
      collectionSchema,
      "collection",
    );
  }

  async setMembers(id: UUID, input: SetCollectionMembersInput): Promise<Collection> {
    return callWorkspaceRpc(
      this.options.supabase,
      "set_collection_members",
      {
        p_collection_id: id,
        p_expected_version: input.expectedVersion,
        p_members: input.members,
      },
      collectionSchema,
      "collection",
    );
  }

  async archive(id: UUID, expectedVersion: number): Promise<Collection> {
    return callWorkspaceRpc(
      this.options.supabase,
      "archive_collection",
      { p_collection_id: id, p_expected_version: expectedVersion },
      collectionSchema,
      "collection",
    );
  }
}

export class PostgresActivityRepository implements ActivityRepository {
  constructor(private readonly options: WorkspaceRepositoryOptions) {}

  async list(
    query: { entityType?: string; entityId?: UUID; limit?: number; offset?: number } = {},
    signal?: AbortSignal,
  ): Promise<ActivityList> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "list_activity",
      { p_workspace_id: this.options.workspaceId, p_query: compactQuery(query) },
      activityListSchema,
      "activity",
    );
  }
}
