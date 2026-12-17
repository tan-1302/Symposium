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
    return this.options.database.open();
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
      record.entityId === ref.id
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
    await this.assertEntity(db, parsed.entityRef);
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
    await db.put("attachments", record);
    return parseContract(attachmentDtoSchema, toAttachmentDto(record), "attachment");
  }

  async finalizeUpload(
    id: UUID,
    entityRef: EntityRef,
    blob: Blob,
  ): Promise<AttachmentDTO> {
    this.options.beforeWrite?.();
    const db = await this.open();
    await this.assertEntity(db, entityRef);
    const record = await db.get("attachments", id);
    if (!record || !this.sameEntity(record, entityRef)) {
      throw new SymposiumError("not_found", "Attachment upload was not found.");
    }
    if (record.state === "ready" && record.data) {
      return parseContract(
        attachmentDtoSchema,
        toAttachmentDto(record),
        "attachment",
      );
    }
    if (record.state === "failed") {
      throw new SymposiumError(
        "validation",
        "This attachment upload already failed. Remove it and try again.",
      );
    }
    if (blob.size !== record.bytes) {
      throw new SymposiumError(
        "validation",
        "The uploaded file size did not match the declared size.",
      );
    }
    const buffer = await blob.arrayBuffer();
    if (!attachmentSignatureMatches(record.mime, new Uint8Array(buffer))) {
      throw new SymposiumError(
        "validation",
        "The uploaded bytes do not match the declared safe file type.",
      );
    }
    const updated: AttachmentRecord = {
      ...record,
      state: "ready",
      data: buffer,
      updatedAt: this.now(),
    };
    await db.put("attachments", updated);
    return parseContract(
      attachmentDtoSchema,
      toAttachmentDto(updated),
      "attachment",
    );
  }

  async failUpload(id: UUID, entityRef: EntityRef): Promise<void> {
    const db = await this.open();
    const record = await db.get("attachments", id);
    if (!record || !this.sameEntity(record, entityRef)) return;
    if (record.state !== "pending") return;
    await db.put("attachments", {
      ...record,
      state: "failed",
      updatedAt: this.now(),
    } satisfies AttachmentRecord);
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
    await this.assertEntity(db, entityRef);
    const record = await db.get("attachments", id);
    if (!record || !this.sameEntity(record, entityRef)) {
      throw new SymposiumError("not_found", "Attachment was not found.");
    }
    await db.delete("attachments", id);
  }
}
