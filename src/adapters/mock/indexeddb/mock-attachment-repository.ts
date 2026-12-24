import type { EntityRef, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import {
  attachmentDtoSchema,
  attachmentSignatureMatches,
  attachmentUploadIntentInputSchema,
  type AttachmentDTO,
  type AttachmentUploadIntentInput,
} from "@/domain/attachments";

import type {
  AttachmentContent,
  AttachmentRepository,
} from "@/application/ports/attachment-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  AttachmentRecord,
  DemoDB,
} from "@/adapters/mock/indexeddb/schema";
import type { IDBPDatabase } from "idb";
import { toAttachmentDto } from "@/adapters/mock/indexeddb/attachments-mappers";

export interface MockAttachmentRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeWrite?: () => void;
}

export class MockAttachmentRepository implements AttachmentRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockAttachmentRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  private async assertEntity(
    db: IDBPDatabase<DemoDB>,
    ref: EntityRef,
  ): Promise<void> {
    const entity =
      ref.type === "observation"
        ? await db.get("observations", ref.id)
        : await db.get("connections", ref.id);
    if (!entity || entity.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Entity was not found.");
    }
  }

  private sameEntity(record: AttachmentRecord, ref: EntityRef): boolean {
    return (
      record.workspaceId === this.options.workspaceId &&
      record.createdBy === this.options.userId &&
      record.entityType === ref.type &&
      record.entityId === ref.id &&
      record.entityRef?.type === ref.type &&
      record.entityRef?.id === ref.id
    );
  }

  async listAttachments(entityRef: EntityRef): Promise<AttachmentDTO[]> {
    const db = await this.open();
    await this.assertEntity(db, entityRef);
    const records = await db.getAllFromIndex("attachments", "by-entity", [
      this.options.workspaceId,
      entityRef.type,
      entityRef.id,
    ]);
    return records
      .filter((record) => this.sameEntity(record, entityRef))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((record) => parseContract(attachmentDtoSchema, toAttachmentDto(record), "attachment"));
  }

  async createUploadIntent(
    input: AttachmentUploadIntentInput,
  ): Promise<AttachmentDTO> {
    this.options.beforeWrite?.();
    const parsed = parseContract(
      attachmentUploadIntentInputSchema,
      input,
      "attachment upload",
    );
    const db = await this.open();
    const tx = db.transaction(
      ["attachments", "observations", "connections"],
      "readwrite",
    );
    try {
      const entityStore =
        parsed.entityRef.type === "observation"
          ? tx.objectStore("observations")
          : tx.objectStore("connections");
      const entity = await entityStore.get(parsed.entityRef.id);
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Entity was not found.");
      }
      const now = this.now();
      const record: AttachmentRecord = {
        id: this.createId(),
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
        entityType: parsed.entityRef.type,
        entityId: parsed.entityRef.id,
        entityRef: parsed.entityRef,
        filename: parsed.filename,
        mime: parsed.mime,
        bytes: parsed.bytes,
        state: "pending",
        createdAt: now,
        updatedAt: now,
      };
      await tx.objectStore("attachments").put(record);
      await tx.done;
      return parseContract(
        attachmentDtoSchema,
        toAttachmentDto(record),
        "attachment",
      );
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async finalizeUpload(
    id: UUID,
    entityRef: EntityRef,
    blob: Blob,
  ): Promise<AttachmentDTO> {
    this.options.beforeWrite?.();
    const db = await this.open();

    // Pre-flight read obtains immutable intent metadata and handles the
    // idempotent already-ready/failed states. The authoritative record is
    // re-read and re-validated inside the write transaction after the
    // asynchronous byte processing completes.
    const previewTx = db.transaction(
      ["attachments", "observations", "connections"],
      "readonly",
    );
    let preview: AttachmentRecord;
    try {
      const entityStore =
        entityRef.type === "observation"
          ? previewTx.objectStore("observations")
          : previewTx.objectStore("connections");
      const entity = await entityStore.get(entityRef.id);
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Entity was not found.");
      }
      const record = await previewTx.objectStore("attachments").get(id);
      if (!record || !this.sameEntity(record, entityRef)) {
        throw new SymposiumError(
          "not_found",
          "Attachment upload was not found.",
        );
      }
      preview = record;
      await previewTx.done;
    } catch (error) {
      try {
        previewTx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await previewTx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }

    if (preview.state === "ready") {
      if (!preview.data) {
        throw new SymposiumError(
          "conflict",
          "This attachment is already finalized but its content is unavailable.",
        );
      }
      return parseContract(
        attachmentDtoSchema,
        toAttachmentDto(preview),
        "attachment",
      );
    }
    if (preview.state === "failed") {
      throw new SymposiumError(
        "validation",
        "This attachment upload already failed. Remove it and try again.",
      );
    }
    if (preview.state !== "pending") {
      throw new SymposiumError(
        "conflict",
        "This attachment is not in a finalizable lifecycle state.",
      );
    }
    if (blob.size !== preview.bytes) {
      throw new SymposiumError(
        "validation",
        "The uploaded file size did not match the declared size.",
      );
    }

    // Complete all asynchronous byte processing before opening the final
    // write transaction so removal can never be overwritten by a stale put.
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!attachmentSignatureMatches(preview.mime, bytes)) {
      throw new SymposiumError(
        "validation",
        "The uploaded bytes do not match the declared safe file type.",
      );
    }

    const tx = db.transaction(
      ["attachments", "observations", "connections"],
      "readwrite",
    );
    try {
      const entityStore =
        entityRef.type === "observation"
          ? tx.objectStore("observations")
          : tx.objectStore("connections");
      const entity = await entityStore.get(entityRef.id);
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Entity was not found.");
      }
      const store = tx.objectStore("attachments");
      const current = await store.get(id);
      if (!current || !this.sameEntity(current, entityRef)) {
        throw new SymposiumError(
          "not_found",
          "Attachment upload was removed before finalization completed.",
        );
      }
      if (current.state === "ready") {
        if (!current.data) {
          throw new SymposiumError(
            "conflict",
            "This attachment is already finalized but its content is unavailable.",
          );
        }
        await tx.done;
        return parseContract(
          attachmentDtoSchema,
          toAttachmentDto(current),
          "attachment",
        );
      }
      if (current.state === "failed") {
        throw new SymposiumError(
          "validation",
          "This attachment upload already failed. Remove it and try again.",
        );
      }
      if (current.state !== "pending") {
        throw new SymposiumError(
          "conflict",
          "This attachment is not in a finalizable lifecycle state.",
        );
      }
      if (current.mime !== preview.mime || current.bytes !== preview.bytes) {
        throw new SymposiumError(
          "conflict",
          "This attachment upload intent changed before finalization completed.",
        );
      }
      if (blob.size !== current.bytes) {
        throw new SymposiumError(
          "validation",
          "The uploaded file size did not match the declared size.",
        );
      }
      if (!attachmentSignatureMatches(current.mime, bytes)) {
        throw new SymposiumError(
          "validation",
          "The uploaded bytes do not match the declared safe file type.",
        );
      }
      const updated: AttachmentRecord = {
        ...current,
        state: "ready",
        data: buffer,
        updatedAt: this.now(),
      };
      await store.put(updated);
      await tx.done;
      return parseContract(
        attachmentDtoSchema,
        toAttachmentDto(updated),
        "attachment",
      );
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async failUpload(id: UUID, entityRef: EntityRef): Promise<void> {
    const db = await this.open();
    const tx = db.transaction("attachments", "readwrite");
    try {
      const store = tx.objectStore("attachments");
      const record = await store.get(id);
      if (!record || !this.sameEntity(record, entityRef)) {
        await tx.done;
        return;
      }
      if (record.state !== "pending") {
        await tx.done;
        return;
      }
      await store.put({
        ...record,
        state: "failed",
        updatedAt: this.now(),
      } satisfies AttachmentRecord);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async readAttachment(
    id: UUID,
    entityRef: EntityRef,
  ): Promise<AttachmentContent> {
    const db = await this.open();
    await this.assertEntity(db, entityRef);
    const record = await db.get("attachments", id);
    if (!record || !this.sameEntity(record, entityRef)) {
      throw new SymposiumError("not_found", "Attachment was not found.");
    }
    if (record.state !== "ready" || !record.data) {
      throw new SymposiumError(
        "not_found",
        "Attachment content is not available for reading.",
      );
    }
    return {
      metadata: parseContract(
        attachmentDtoSchema,
        toAttachmentDto(record),
        "attachment",
      ),
      blob: new Blob([record.data], { type: record.mime }),
    };
  }

  async removeAttachment(id: UUID, entityRef: EntityRef): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(
      ["attachments", "observations", "connections"],
      "readwrite",
    );
    try {
      const entityStore =
        entityRef.type === "observation"
          ? tx.objectStore("observations")
          : tx.objectStore("connections");
      const entity = await entityStore.get(entityRef.id);
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Entity was not found.");
      }
      const store = tx.objectStore("attachments");
      const record = await store.get(id);
      if (!record || !this.sameEntity(record, entityRef)) {
        throw new SymposiumError("not_found", "Attachment was not found.");
      }
      await store.delete(id);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }
}
