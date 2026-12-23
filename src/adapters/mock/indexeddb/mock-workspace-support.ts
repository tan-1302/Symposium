import { z } from "zod";

import {
  entityRefSchema,
  type EntityRef,
  type ISODate,
  type UUID,
} from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import type {
  ActivityEventRecord,
  DatasetRevisionMeta,
  MetaRecord,
} from "@/adapters/mock/indexeddb/schema";

export type WorkspaceDataset = "notes" | "checklists" | "collections";

/**
 * Authoritative per-workspace dataset revision metadata is stored in the
 * existing generic `meta` key-value store (no schema-version migration). It is
 * bumped inside the same readwrite IndexedDB transaction as every relevant
 * mutation and read inside the same readonly transaction as list pages.
 */
export interface MetaStoreLike {
  get(key: string): Promise<unknown>;
  put(value: MetaRecord): Promise<unknown>;
}

export function datasetRevisionKey(
  workspaceId: UUID,
  dataset: WorkspaceDataset,
): string {
  return `dataset-revision:${workspaceId}:${dataset}`;
}

function isDatasetRevisionMeta(
  value: unknown,
): value is DatasetRevisionMeta {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<DatasetRevisionMeta>;
  return (
    candidate.kind === "dataset-revision" &&
    typeof candidate.workspaceId === "string" &&
    typeof candidate.dataset === "string" &&
    typeof candidate.revision === "number" &&
    Number.isInteger(candidate.revision) &&
    candidate.revision >= 0
  );
}

export async function readDatasetRevision(
  metaStore: MetaStoreLike,
  workspaceId: UUID,
  dataset: WorkspaceDataset,
): Promise<number> {
  const key = datasetRevisionKey(workspaceId, dataset);
  const record = (await metaStore.get(key)) as MetaRecord | undefined;
  if (!record) return 0;
  if (!isDatasetRevisionMeta(record.value)) {
    throw new SymposiumError(
      "internal",
      "Dataset revision metadata is invalid.",
    );
  }
  if (
    record.value.workspaceId !== workspaceId ||
    record.value.dataset !== dataset
  ) {
    throw new SymposiumError(
      "internal",
      "Dataset revision metadata does not match the requested dataset.",
    );
  }
  return record.value.revision;
}

export async function bumpDatasetRevision(
  metaStore: MetaStoreLike,
  workspaceId: UUID,
  dataset: WorkspaceDataset,
  updatedAt: ISODate,
): Promise<number> {
  const nextRevision =
    (await readDatasetRevision(metaStore, workspaceId, dataset)) + 1;
  const record: MetaRecord = {
    key: datasetRevisionKey(workspaceId, dataset),
    value: {
      kind: "dataset-revision",
      workspaceId,
      dataset,
      revision: nextRevision,
      updatedAt,
    },
  };
  await metaStore.put(record);
  return nextRevision;
}

export const workspaceEntityRefsSchema = z.array(entityRefSchema).max(24);

export function abortIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

export function entityLinkKey(parentId: UUID, ref: EntityRef): string {
  return `${parentId}:${ref.type}:${ref.id}`;
}

export function memberLinkKey(collectionId: UUID, ref: EntityRef): string {
  return `${collectionId}:${ref.type}:${ref.id}`;
}

export function compareEntityRefs(a: EntityRef, b: EntityRef): number {
  const byType = a.type.localeCompare(b.type);
  return byType !== 0 ? byType : a.id.localeCompare(b.id);
}

export function sortEntityRefs(refs: readonly EntityRef[]): EntityRef[] {
  return [...refs].sort(compareEntityRefs);
}

export function parseEntityRefs(input: unknown): EntityRef[] {
  return parseContract(workspaceEntityRefsSchema, input, "entity references");
}

export function assertUniqueEntityRefs(refs: readonly EntityRef[]): void {
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = `${ref.type}:${ref.id}`;
    if (seen.has(key)) {
      throw new SymposiumError(
        "validation",
        "Duplicate entity references are not allowed.",
      );
    }
    seen.add(key);
  }
}

export async function assertEntityRefsExist(
  getEntity: (ref: EntityRef) => Promise<{ workspaceId: UUID } | undefined>,
  workspaceId: UUID,
  refs: readonly EntityRef[],
): Promise<void> {
  assertUniqueEntityRefs(refs);
  for (const ref of refs) {
    const record = await getEntity(ref);
    if (!record || record.workspaceId !== workspaceId) {
      throw new SymposiumError("not_found", "Entity was not found.");
    }
  }
}

export async function assertScopedRecordExists(
  getRecord: (id: UUID) => Promise<{ workspaceId: UUID } | undefined>,
  workspaceId: UUID,
  id: UUID,
): Promise<void> {
  const record = await getRecord(id);
  if (!record || record.workspaceId !== workspaceId) {
    throw new SymposiumError("not_found", "Entity was not found.");
  }
}

export function activityRecord(input: {
  readonly id: UUID;
  readonly workspaceId: UUID;
  readonly actorId: UUID;
  readonly entityType: ActivityEventRecord["entityType"];
  readonly entityId: UUID;
  readonly event: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly createdAt: ISODate;
}): ActivityEventRecord {
  return {
    id: input.id,
    workspaceId: input.workspaceId,
    actorId: input.actorId,
    entityType: input.entityType,
    entityId: input.entityId,
    event: input.event,
    metadata: input.metadata ? { ...input.metadata } : {},
    createdAt: input.createdAt,
  };
}

export async function rollbackTransaction(tx: {
  abort(): void;
  done: Promise<unknown>;
}): Promise<void> {
  try {
    tx.abort();
  } catch {
    // Transaction already completed or aborted.
  }
  try {
    await tx.done;
  } catch {
    // Expected AbortError / abort rejection.
  }
}
