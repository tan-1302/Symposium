import type { EntityRef, UUID } from "@/domain/contracts";
import type {
  AttachmentDTO,
  AttachmentUploadIntentInput,
} from "@/domain/attachments";

export interface AttachmentContent {
  readonly metadata: AttachmentDTO;
  readonly blob: Blob;
}

export interface AttachmentRepository {
  listAttachments(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<AttachmentDTO[]>;
  createUploadIntent(input: AttachmentUploadIntentInput): Promise<AttachmentDTO>;
  finalizeUpload(
    id: UUID,
    entityRef: EntityRef,
    blob: Blob,
  ): Promise<AttachmentDTO>;
  failUpload(id: UUID, entityRef: EntityRef): Promise<void>;
  readAttachment(id: UUID, entityRef: EntityRef): Promise<AttachmentContent>;
  removeAttachment(id: UUID, entityRef: EntityRef): Promise<void>;
}
