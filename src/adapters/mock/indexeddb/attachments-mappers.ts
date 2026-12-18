import type { AttachmentDTO } from "@/domain/attachments";
import type { AttachmentRecord } from "@/adapters/mock/indexeddb/schema";

export function toAttachmentDto(record: AttachmentRecord): AttachmentDTO {
  return {
    id: record.id,
    entityRef: record.entityRef,
    filename: record.filename,
    mime: record.mime,
    bytes: record.bytes,
    state: record.state,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
