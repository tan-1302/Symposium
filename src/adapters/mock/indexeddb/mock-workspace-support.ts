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
} from "@/adapters/mock/indexeddb/schema";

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
