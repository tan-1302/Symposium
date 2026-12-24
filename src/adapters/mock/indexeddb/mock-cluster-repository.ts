import type { IDBPDatabase } from "idb";

import {
  hashMutationRequest,
} from "@/adapters/mock/indexeddb/idempotency";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  ClusterMemberRecord,
  ClusterRecord,
  DemoDB,
  ObservationRecord,
} from "@/adapters/mock/indexeddb/schema";
import type { ClusterRepository } from "@/application/ports/cluster-repository";
import {
  idempotencyScopeKey,
  mutationOptionsSchema,
  parseContract,
  SymposiumError,
  versionedDeleteInputSchema,
  type IdempotencyOperation,
  type IdempotencyRecord,
  type MutationOptions,
  type UUID,
  type VersionedDeleteOptions,
} from "@/domain/contracts";
import {
  clusterDeleteResultSchema,
  clusterSchema,
  createClusterInputSchema,
  defaultClusterStyle,
  normalizeClusterName,
  sortClusters,
  updateClusterInputSchema,
  type Cluster,
  type ClusterDeleteResult,
  type ClusterMember,
  type CreateClusterInput,
  type UpdateClusterInput,
} from "@/domain/clusters";

export interface MockClusterRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeRead?: () => void;
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

function sortMembers(members: readonly ClusterMember[]): ClusterMember[] {
  return [...members].sort((left, right) =>
    left.observationId.localeCompare(right.observationId),
  );
}

function toClusterDto(
  record: ClusterRecord,
  members: readonly ClusterMemberRecord[],
): Cluster {
  return parseContract(
    clusterSchema,
    {
      id: record.id,
      name: record.name,
      style: record.style,
      members: sortMembers(
        members.map((member) => ({
          observationId: member.observationId,
          isPrimary: member.isPrimary,
        })),
      ),
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    "cluster",
  );
}

export class MockClusterRepository implements ClusterRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockClusterRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  async listClusters(signal?: AbortSignal): Promise<Cluster[]> {
    abortIfNeeded(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    const records = await db.getAllFromIndex(
      "clusters",
      "by-workspace",
      this.options.workspaceId,
    );
    const clusters: Cluster[] = [];
    for (const record of records) {
      const members = await db.getAllFromIndex("clusterMembers", "by-cluster", [
        this.options.workspaceId,
        record.id,
      ]);
      clusters.push(toClusterDto(record, members));
    }
    abortIfNeeded(signal);
    return sortClusters(clusters);
  }

  async createCluster(
    input: CreateClusterInput,
    options: MutationOptions,
  ): Promise<Cluster> {
    abortIfNeeded(options.signal);
    const parsed = parseContract(
      createClusterInputSchema,
      input,
      "cluster",
    );
    const parsedOptions = parseContract(
      mutationOptionsSchema,
      { idempotencyKey: options.idempotencyKey },
      "idempotency options",
    );

    const values = {
      name: normalizeClusterName(parsed.name),
      style: parsed.style ?? defaultClusterStyle,
      members: sortMembers(parsed.members ?? []),
    };
    const requestHash = await hashMutationRequest(values);
    const db = await this.open();
    const operation: IdempotencyOperation = "create:cluster";
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      operation,
      parsedOptions.idempotencyKey,
    );

    const tx = db.transaction(
      ["clusters", "clusterMembers", "observations", "idempotency"],
      "readwrite",
    );

    try {
      const clusterStore = tx.objectStore("clusters");
      const memberStore = tx.objectStore("clusterMembers");
      const observationStore = tx.objectStore("observations");
      const idempotencyStore = tx.objectStore("idempotency");
      const existing = await idempotencyStore.get(scopeKey);

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new SymposiumError(
            "conflict",
            "The idempotency key was already used for a different request.",
          );
        }
        const original = await clusterStore.get(existing.resultId);
        if (!original || original.workspaceId !== this.options.workspaceId) {
          throw new SymposiumError(
            "not_found",
            "The cluster created by this request is no longer available.",
          );
        }
        const originalMembers = await memberStore
          .index("by-cluster")
          .getAll([this.options.workspaceId, original.id]);
        await tx.done;
        return toClusterDto(original, originalMembers);
      }

      await this.assertMembersValid(
        observationStore,
        values.members.map((member) => member.observationId),
      );

      // Reassign explicit primary visual group: at most one primary membership
      // per observation across every cluster in this workspace.
      for (const member of values.members) {
        if (!member.isPrimary) continue;
        await this.clearOtherPrimaries(memberStore, member.observationId, null);
      }

      const now = this.now();
      const entity = parseContract(
        clusterSchema,
        {
          id: this.createId(),
          name: values.name,
          style: values.style,
          members: values.members,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        "cluster",
      );
      const record: ClusterRecord = {
        id: entity.id,
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        name: entity.name,
        style: entity.style,
        version: entity.version,
        createdAt: entity.createdAt,
        updatedAt: entity.updatedAt,
      };
      await clusterStore.put(record);

      for (const member of entity.members) {
        const memberRecord: ClusterMemberRecord = {
          key: `${entity.id}:${member.observationId}`,
          workspaceId: this.options.workspaceId,
          clusterId: entity.id,
          observationId: member.observationId,
          isPrimary: member.isPrimary,
        };
        await memberStore.put(memberRecord);
      }

      const idempotencyRecord: IdempotencyRecord = {
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation,
        key: parsedOptions.idempotencyKey,
        requestHash,
        resultId: entity.id,
        createdAt: now,
      };
      await idempotencyStore.put(idempotencyRecord);
      await tx.done;
      return entity;
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  async updateCluster(
    id: UUID,
    input: UpdateClusterInput,
    signal?: AbortSignal,
  ): Promise<Cluster> {
    abortIfNeeded(signal);
    const patch = parseContract(
      updateClusterInputSchema,
      input,
      "cluster update",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["clusters", "clusterMembers", "observations"],
      "readwrite",
    );

    try {
      const clusterStore = tx.objectStore("clusters");
      const memberStore = tx.objectStore("clusterMembers");
      const observationStore = tx.objectStore("observations");
      const record = await clusterStore.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Cluster was not found.");
      }
      if (record.version !== patch.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The cluster changed since it was loaded. Reload and try again.",
        );
      }

      const currentMembers = (
        await memberStore
          .index("by-cluster")
          .getAll([this.options.workspaceId, record.id])
      ).map((member) => ({
        observationId: member.observationId,
        isPrimary: member.isPrimary,
      }));

      const nextMembers =
        patch.members === undefined
          ? sortMembers(currentMembers)
          : sortMembers(patch.members);

      if (patch.members !== undefined) {
        await this.assertMembersValid(
          observationStore,
          nextMembers.map((member) => member.observationId),
        );
        for (const member of nextMembers) {
          if (!member.isPrimary) continue;
          await this.clearOtherPrimaries(
            memberStore,
            member.observationId,
            record.id,
          );
        }
      }

      const updatedRecord: ClusterRecord = {
        ...record,
        name:
          patch.name === undefined
            ? record.name
            : normalizeClusterName(patch.name),
        style: patch.style ?? record.style,
        version: record.version + 1,
        updatedAt: this.now(),
      };
      await clusterStore.put(updatedRecord);

      if (patch.members !== undefined) {
        const keys = await memberStore
          .index("by-cluster")
          .getAllKeys([this.options.workspaceId, record.id]);
        for (const key of keys) {
          // Delete only this cluster's membership rows; Observations remain.
          await memberStore.delete(key);
        }
        for (const member of nextMembers) {
          const memberRecord: ClusterMemberRecord = {
            key: `${record.id}:${member.observationId}`,
            workspaceId: this.options.workspaceId,
            clusterId: record.id,
            observationId: member.observationId,
            isPrimary: member.isPrimary,
          };
          await memberStore.put(memberRecord);
        }
      }

      await tx.done;
      return toClusterDto(
        updatedRecord,
        nextMembers.map((member) => ({
          key: `${record.id}:${member.observationId}`,
          workspaceId: this.options.workspaceId,
          clusterId: record.id,
          observationId: member.observationId,
          isPrimary: member.isPrimary,
        })),
      );
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  async deleteCluster(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ClusterDeleteResult> {
    const parsed = parseContract(
      versionedDeleteInputSchema,
      {
        expectedVersion: options.expectedVersion,
        idempotencyKey: options.idempotencyKey,
      },
      "cluster delete",
    );
    const db = await this.open();
    const tx = db.transaction(["clusters", "clusterMembers"], "readwrite");

    try {
      const clusterStore = tx.objectStore("clusters");
      const memberStore = tx.objectStore("clusterMembers");
      const record = await clusterStore.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Cluster was not found.");
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The cluster changed since it was loaded. Reload and try again.",
        );
      }

      const keys = await memberStore
        .index("by-cluster")
        .getAllKeys([this.options.workspaceId, record.id]);
      for (const key of keys) {
        await memberStore.delete(key);
      }
      // Only the cluster and its memberships are removed; observations,
      // relationships, research and layouts are never deleted here.
      await clusterStore.delete(record.id);
      await tx.done;

      return parseContract(
        clusterDeleteResultSchema,
        { id: record.id, version: record.version + 1 },
        "cluster delete result",
      );
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  private async assertMembersValid(
    observationStore: {
      get(id: UUID): Promise<ObservationRecord | undefined>;
    },
    observationIds: readonly UUID[],
  ): Promise<void> {
    for (const observationId of observationIds) {
      const observation = await observationStore.get(observationId);
      if (
        !observation ||
        observation.workspaceId !== this.options.workspaceId ||
        observation.status === "archived"
      ) {
        throw new SymposiumError(
          "validation",
          "A cluster member was not found as an active observation in this workspace.",
        );
      }
    }
  }

  private async clearOtherPrimaries(
    memberStore: {
      index(name: "by-observation"): {
        getAll(key: [string, string]): Promise<ClusterMemberRecord[]>;
      };
    },
    observationId: UUID,
    exceptClusterId: string | null,
  ): Promise<void> {
    const rows = await memberStore
      .index("by-observation")
      .getAll([this.options.workspaceId, observationId]);
    for (const row of rows) {
      if (!row.isPrimary) continue;
      if (row.clusterId === exceptClusterId) continue;
      await (
        memberStore as unknown as {
          put(value: ClusterMemberRecord): Promise<unknown>;
        }
      ).put({ ...row, isPrimary: false });
    }
  }

  private async settleFailedTransaction(tx: {
    abort(): void;
    done: Promise<unknown>;
  }): Promise<void> {
    try {
      tx.abort();
    } catch {
      // Already completed or aborted.
    }
    try {
      await tx.done;
    } catch {
      // Expected AbortError; the caller re-throws the original failure.
    }
  }
}
