import type { AttachmentDTO } from "@/domain/attachments";
import { SymposiumError } from "@/domain/contracts";
import type { AttachmentRecord } from "@/adapters/mock/indexeddb/schema";

export function toAttachmentDto(record: AttachmentRecord): AttachmentDTO {
  if (!record.entityRef) {
    throw new SymposiumError(
      "internal",
      "Attachment metadata is not bound to a graph entity.",
    );
  }
  if (record.state === "deleting") {
    throw new SymposiumError(
      "not_found",
      "Attachment content is not available for reading.",
    );
  }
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
