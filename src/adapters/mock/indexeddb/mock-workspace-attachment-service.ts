import type { IDBPDatabase } from "idb";

import {
  parseContract,
  SymposiumError,
  type UUID,
} from "@/domain/contracts";
import {
  attachmentSignatureMatches,
  MAX_ATTACHMENT_BYTES,
} from "@/domain/attachments";
import {
  ATTACHMENT_BUCKET,
  attachmentCleanupItemSchema,
  attachmentContentTicketSchema,
  attachmentServerSchema,
  attachmentUploadIntentRequestSchema,
  attachmentUploadTicketSchema,
  type AttachmentCleanupItem,
  type AttachmentContentTicket,
  type AttachmentParent,
  type AttachmentServerDTO,
  type AttachmentUploadIntentRequest,
  type AttachmentUploadTicket,
} from "@/domain/workspace-attachments";

import type { AttachmentService } from "@/application/ports/workspace-repositories";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  AttachmentCleanupRecord,
  AttachmentRecord,
  DemoDB,
} from "@/adapters/mock/indexeddb/schema";
import {
  activityRecord,
  rollbackTransaction,
} from "@/adapters/mock/indexeddb/mock-workspace-support";

export interface MockAttachmentServiceOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeWrite?: () => void;
}

const INTENT_TTL_MS = 15 * 60 * 1000;

function toServerDto(record: AttachmentRecord): AttachmentServerDTO {
  return parseContract(
    attachmentServerSchema,
    {
      id: record.id,
      parent: { type: record.entityType, id: record.entityId },
      ...(record.entityType === "observation" ||
      record.entityType === "connection"
        ? {
            entityRef: {
              type: record.entityType,
              id: record.entityId,
            },
          }
        : {}),
      filename: record.filename,
      mime: record.mime,
      bytes: record.bytes,
      state: record.state,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    "attachment",
  );
}

function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export class MockAttachmentService implements AttachmentService {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockAttachmentServiceOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  private async assertParentExists(
    db: IDBPDatabase<DemoDB>,
    parent: { readonly type: string; readonly id: UUID },
  ): Promise<void> {
    let record: { workspaceId: string } | undefined;
    if (parent.type === "observation") {
      record = await db.get("observations", parent.id);
    } else if (parent.type === "connection") {
      record = await db.get("connections", parent.id);
    } else if (parent.type === "note") {
      record = await db.get("notes", parent.id);
    } else if (parent.type === "research_entry") {
      record = await db.get("researchEntries", parent.id);
    }
    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Attachment parent was not found.");
    }
  }

  async list(
    parent: AttachmentParent,
    signal?: AbortSignal,
  ): Promise<AttachmentServerDTO[]> {
    if (signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    const parsed = parseContract(
      attachmentUploadIntentRequestSchema.shape.parent,
      parent,
      "attachment parent",
    );
    const db = await this.open();
    await this.assertParentExists(db, parsed);
    const records = await db.getAllFromIndex("attachments", "by-entity", [
      this.options.workspaceId,
      parsed.type,
      parsed.id,
    ]);
    return records
      .filter(
        (record) =>
          record.workspaceId === this.options.workspaceId &&
          record.createdBy === this.options.userId &&
          record.entityType === parsed.type &&
          record.entityId === parsed.id &&
          record.state !== "deleting",
      )
      .sort((a, b) => {
        const byUpdated = b.updatedAt.localeCompare(a.updatedAt);
        return byUpdated !== 0 ? byUpdated : a.id.localeCompare(b.id);
      })
      .map(toServerDto);
  }

  async createUploadTicket(
    input: AttachmentUploadIntentRequest,
  ): Promise<AttachmentUploadTicket> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      attachmentUploadIntentRequestSchema,
      input,
      "attachment upload intent",
    );
    if (
      !parsed.filename ||
      /[/\\\u0000-\u001f\u007f]/.test(parsed.filename)
    ) {
      throw new SymposiumError(
        "validation",
        "Choose a filename without path separators or control characters.",
      );
    }
    const db = await this.open();
    const tx = db.transaction(
      [
        "attachments",
        "observations",
        "connections",
        "notes",
        "researchEntries",
        "activityEvents",
      ],
      "readwrite",
    );
    try {
      const parentOk = await this.parentExistsInTx(tx, parsed.parent);
      if (!parentOk) {
        throw new SymposiumError(
          "not_found",
          "Attachment parent was not found.",
        );
      }
      const existing = await tx
        .objectStore("attachments")
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      const active = existing.filter(
        (record) => record.state === "pending" || record.state === "ready",
      );
      if (active.length >= 500) {
        throw new SymposiumError(
          "validation",
          "Attachment quota reached for this workspace.",
        );
      }
      const pendingByActor = existing.filter(
        (record) =>
          record.createdBy === this.options.userId &&
          record.state === "pending",
      );
      if (pendingByActor.length >= 20) {
        throw new SymposiumError(
          "validation",
          "Too many pending uploads. Finish or remove an upload first.",
        );
      }
      const now = this.now();
      const expiresAt = new Date(
        new Date(now).getTime() + INTENT_TTL_MS,
      ).toISOString();
      const id = this.createId();
      const storagePath = `workspace/${this.options.workspaceId}/${id}/${this.createId()}`;
      const record: AttachmentRecord = {
        id,
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        entityType: parsed.parent.type,
        entityId: parsed.parent.id,
        ...(parsed.parent.type === "observation" ||
        parsed.parent.type === "connection"
          ? {
              entityRef: {
                type: parsed.parent.type,
                id: parsed.parent.id,
              },
            }
          : {}),
        filename: parsed.filename,
        mime: parsed.mime,
        bytes: parsed.bytes,
        state: "pending",
        createdAt: now,
        updatedAt: now,
        storagePath,
        expiresAt,
      };
      await tx.objectStore("attachments").put(record);
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "attachment",
          entityId: id,
          event: "attachment.intent_created",
          metadata: {
            mime: parsed.mime,
            bytes: parsed.bytes,
            parentType: parsed.parent.type,
          },
          createdAt: now,
        }),
      );
      await tx.done;
      const token = this.createId();
      return parseContract(
        attachmentUploadTicketSchema,
        {
          attachment: toServerDto(record),
          bucket: ATTACHMENT_BUCKET,
          path: storagePath,
          token,
          signedUrl: `mock://attachments/upload/${encodeURIComponent(storagePath)}?token=${token}`,
          expiresAt,
        },
        "attachment upload ticket",
      );
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  private async parentExistsInTx(
    tx: {
      objectStore(name: string): {
        get(key: string): Promise<{ workspaceId: string } | undefined>;
      };
    },
    parent: { readonly type: string; readonly id: string },
  ): Promise<boolean> {
    let record: { workspaceId: string } | undefined;
    if (parent.type === "observation") {
      record = await tx.objectStore("observations").get(parent.id);
    } else if (parent.type === "connection") {
      record = await tx.objectStore("connections").get(parent.id);
    } else if (parent.type === "note") {
      record = await tx.objectStore("notes").get(parent.id);
    } else if (parent.type === "research_entry") {
      record = await tx.objectStore("researchEntries").get(parent.id);
    }
    return Boolean(record && record.workspaceId === this.options.workspaceId);
  }

  async upload(ticket: AttachmentUploadTicket, blob: Blob): Promise<void> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      attachmentUploadTicketSchema,
      ticket,
      "attachment upload ticket",
    );
    if (blob.size > MAX_ATTACHMENT_BYTES) {
      throw new SymposiumError(
        "validation",
        "The uploaded file exceeds the supported size.",
      );
    }
    const buffer = await blob.arrayBuffer();
    const db = await this.open();
    const tx = db.transaction("attachments", "readwrite");
    try {
      const store = tx.objectStore("attachments");
      const record = await store.get(parsed.attachment.id);
      if (
        !record ||
        record.workspaceId !== this.options.workspaceId ||
        record.createdBy !== this.options.userId ||
        record.entityType !== parsed.attachment.parent.type ||
        record.entityId !== parsed.attachment.parent.id
      ) {
        throw new SymposiumError(
          "not_found",
          "Attachment upload was not found.",
        );
      }
      if (record.state === "deleting") {
        throw new SymposiumError(
          "not_found",
          "Attachment upload was removed before upload completed.",
        );
      }
      if (record.state !== "pending") {
        throw new SymposiumError(
          "conflict",
          "This attachment upload is not accepting content.",
        );
      }
      if (record.storagePath !== parsed.path) {
        throw new SymposiumError(
          "validation",
          "The upload ticket does not match this attachment intent.",
        );
      }
      await store.put({
        ...record,
        data: buffer,
      } satisfies AttachmentRecord);
      await tx.done;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async finalize(id: UUID): Promise<AttachmentServerDTO> {
    this.options.beforeWrite?.();
    const db = await this.open();
    const tx = db.transaction(
      [
        "attachments",
        "observations",
        "connections",
        "notes",
        "researchEntries",
        "activityEvents",
      ],
      "readwrite",
    );
    try {
      const store = tx.objectStore("attachments");
      const record = await store.get(id);
      if (
        !record ||
        record.workspaceId !== this.options.workspaceId ||
        record.createdBy !== this.options.userId
      ) {
        throw new SymposiumError(
          "not_found",
          "Attachment upload was not found.",
        );
      }
      if (
        !(await this.parentExistsInTx(tx, {
          type: record.entityType,
          id: record.entityId,
        }))
      ) {
        throw new SymposiumError(
          "not_found",
          "Attachment parent was not found.",
        );
      }
      if (record.state === "ready") {
        await tx.done;
        return toServerDto(record);
      }
      if (record.state === "deleting") {
        throw new SymposiumError(
          "not_found",
          "Attachment upload was removed before finalization completed.",
        );
      }
      if (record.state === "failed") {
        throw new SymposiumError(
          "validation",
          "This attachment upload already failed. Remove it and try again.",
        );
      }
      if (record.state !== "pending") {
        throw new SymposiumError(
          "conflict",
          "This attachment is not in a finalizable lifecycle state.",
        );
      }
      const now = this.now();
      if (!record.expiresAt || record.expiresAt <= now) {
        throw new SymposiumError(
          "conflict",
          "The attachment upload intent has expired. Start a new upload.",
        );
      }
      if (!record.data) {
        throw new SymposiumError(
          "validation",
          "The uploaded file was not found.",
        );
      }
      if (record.data.byteLength !== record.bytes) {
        throw new SymposiumError(
          "validation",
          "The uploaded file size did not match the declared size.",
        );
      }
      const bytes = new Uint8Array(record.data);
      if (!attachmentSignatureMatches(record.mime, bytes)) {
        throw new SymposiumError(
          "validation",
          "The uploaded bytes do not match the declared safe file type.",
        );
      }
      const updated: AttachmentRecord = {
        ...record,
        state: "ready",
        updatedAt: now,
      };
      await store.put(updated);
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "attachment",
          entityId: record.id,
          event: "attachment.finalized",
          metadata: { mime: record.mime, bytes: record.bytes },
          createdAt: now,
        }),
      );
      await tx.done;
      return toServerDto(updated);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async fail(id: UUID): Promise<AttachmentServerDTO> {
    this.options.beforeWrite?.();
    const db = await this.open();
    const tx = db.transaction(
      ["attachments", "activityEvents"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("attachments");
      const record = await store.get(id);
      if (
        !record ||
        record.workspaceId !== this.options.workspaceId ||
        record.createdBy !== this.options.userId
      ) {
        throw new SymposiumError(
          "not_found",
          "Attachment upload was not found.",
        );
      }
      if (record.state !== "pending") {
        await tx.done;
        return toServerDto(record);
      }
      const now = this.now();
      const updated: AttachmentRecord = {
        ...record,
        state: "failed",
        updatedAt: now,
      };
      await store.put(updated);
      await tx.objectStore("activityEvents").put(
        activityRecord({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          actorId: this.options.userId,
          entityType: "attachment",
          entityId: record.id,
          event: "attachment.failed",
          createdAt: now,
        }),
      );
      await tx.done;
      return toServerDto(updated);
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async content(id: UUID): Promise<AttachmentContentTicket> {
    const db = await this.open();
    const record = await db.get("attachments", id);
    if (
      !record ||
      record.workspaceId !== this.options.workspaceId ||
      record.createdBy !== this.options.userId ||
      record.state !== "ready" ||
      !record.data
    ) {
      throw new SymposiumError(
        "not_found",
        "Attachment content is not available for reading.",
      );
    }
    await this.assertParentExists(db, {
      type: record.entityType,
      id: record.entityId,
    });
    const base64 = bufferToBase64(record.data);
    return parseContract(
      attachmentContentTicketSchema,
      {
        attachment: toServerDto(record),
        bucket: ATTACHMENT_BUCKET,
        url: `data:${record.mime};base64,${base64}`,
        expiresInSeconds: 60,
      },
      "attachment content",
    );
  }

  async readBytes(id: UUID): Promise<Blob> {
    const db = await this.open();
    const record = await db.get("attachments", id);
    if (
      !record ||
      record.workspaceId !== this.options.workspaceId ||
      record.createdBy !== this.options.userId ||
      record.state !== "ready" ||
      !record.data
    ) {
      throw new SymposiumError(
        "not_found",
        "Attachment content is not available for reading.",
      );
    }
    await this.assertParentExists(db, {
      type: record.entityType,
      id: record.entityId,
    });
    return new Blob([record.data], { type: record.mime });
  }

  async remove(id: UUID): Promise<void> {
    this.options.beforeWrite?.();
    const db = await this.open();
    const tx = db.transaction(
      ["attachments", "attachmentCleanup", "activityEvents"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("attachments");
      const record = await store.get(id);
      if (
        !record ||
        record.workspaceId !== this.options.workspaceId ||
        record.createdBy !== this.options.userId
      ) {
        throw new SymposiumError("not_found", "Attachment was not found.");
      }
      if (record.state !== "deleting") {
        const now = this.now();
        await store.put({
          ...record,
          state: "deleting",
          updatedAt: now,
        } satisfies AttachmentRecord);
        await tx.objectStore("activityEvents").put(
          activityRecord({
            id: this.createId(),
            workspaceId: this.options.workspaceId,
            actorId: this.options.userId,
            entityType: "attachment",
            entityId: record.id,
            event: "attachment.removed",
            metadata: { previousState: record.state },
            createdAt: now,
          }),
        );
      }
      const cleanupStore = tx.objectStore("attachmentCleanup");
      const existing = await cleanupStore
        .index("by-attachment")
        .get([this.options.workspaceId, record.id]);
      if (!existing) {
        const now = this.now();
        await cleanupStore.put({
          id: this.createId(),
          workspaceId: this.options.workspaceId,
          attachmentId: record.id,
          storagePath: record.storagePath ?? "",
          reason: "removed",
          attempts: 0,
          createdAt: now,
          updatedAt: now,
        } satisfies AttachmentCleanupRecord);
      }
      await tx.done;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  private async enqueueUnusable(
    db: IDBPDatabase<DemoDB>,
  ): Promise<void> {
    const tx = db.transaction(
      ["attachments", "attachmentCleanup"],
      "readwrite",
    );
    try {
      const records = await tx
        .objectStore("attachments")
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      const cleanupStore = tx.objectStore("attachmentCleanup");
      const cleanupIndex = cleanupStore.index("by-attachment");
      const now = this.now();
      for (const record of records) {
        if (record.workspaceId !== this.options.workspaceId) continue;
        const expiredPending =
          record.state === "pending" &&
          (!record.expiresAt || record.expiresAt < now);
        const failed = record.state === "failed";
        if (!expiredPending && !failed) continue;
        const existing = await cleanupIndex.get([
          this.options.workspaceId,
          record.id,
        ]);
        if (!existing) {
          await cleanupStore.put({
            id: this.createId(),
            workspaceId: this.options.workspaceId,
            attachmentId: record.id,
            storagePath: record.storagePath ?? "",
            reason: expiredPending ? "expired_intent" : "failed_upload",
            attempts: 0,
            createdAt: now,
            updatedAt: now,
          } satisfies AttachmentCleanupRecord);
        }
        await tx.objectStore("attachments").put({
          ...record,
          state: "deleting",
          updatedAt: now,
        } satisfies AttachmentRecord);
      }
      await tx.done;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
  }

  async listCleanup(limit = 20): Promise<AttachmentCleanupItem[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new SymposiumError(
        "validation",
        "Cleanup limit must be between 1 and 100.",
      );
    }
    const db = await this.open();
    await this.enqueueUnusable(db);
    const records = await db.getAllFromIndex(
      "attachmentCleanup",
      "by-workspace",
      this.options.workspaceId,
    );
    return records
      .filter((record) => record.workspaceId === this.options.workspaceId)
      .sort((a, b) => {
        const byCreated = a.createdAt.localeCompare(b.createdAt);
        return byCreated !== 0 ? byCreated : a.id.localeCompare(b.id);
      })
      .slice(0, limit)
      .map((record) =>
        parseContract(
          attachmentCleanupItemSchema,
          {
            id: record.id,
            attachmentId: record.attachmentId,
            storagePath: record.storagePath,
            reason: record.reason,
            attempts: record.attempts,
          },
          "attachment cleanup item",
        ),
      );
  }

  async cleanup(
    limit = 20,
  ): Promise<{ processed: number; completed: number; failed: number }> {
    const items = await this.listCleanup(limit);
    const db = await this.open();
    const tx = db.transaction(
      ["attachments", "attachmentCleanup", "activityEvents"],
      "readwrite",
    );
    let completed = 0;
    try {
      const attachmentStore = tx.objectStore("attachments");
      const cleanupStore = tx.objectStore("attachmentCleanup");
      const now = this.now();
      for (const item of items) {
        const attachment = await attachmentStore.get(item.attachmentId);
        if (
          attachment &&
          attachment.workspaceId === this.options.workspaceId &&
          attachment.state === "deleting"
        ) {
          await attachmentStore.delete(item.attachmentId);
          await tx.objectStore("activityEvents").put(
            activityRecord({
              id: this.createId(),
              workspaceId: this.options.workspaceId,
              actorId: this.options.userId,
              entityType: "attachment",
              entityId: item.attachmentId,
              event: "attachment.purged",
              metadata: { reason: item.reason },
              createdAt: now,
            }),
          );
        }
        await cleanupStore.delete(item.id);
        completed += 1;
      }
      await tx.done;
    } catch (error) {
      await rollbackTransaction(tx);
      throw error;
    }
    return {
      processed: items.length,
      completed,
      failed: items.length - completed,
    };
  }
}
