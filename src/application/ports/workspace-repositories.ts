/**
 * Workspace productivity and attachment repository ports (BE-05).
 *
 * Adapter-neutral interfaces consumed by future HTTP/InMemory adapters; the
 * PostgreSQL implementations live in `src/server/workspace/`.
 */
import type { EntityRef, MutationOptions, UUID } from "@/domain/contracts";
import type {
  ArchiveNoteInput,
  CreateNoteInput,
  DeleteNoteInput,
  Note,
  NoteList,
  NoteListQuery,
  UpdateNoteInput,
} from "@/domain/notes";
import type {
  Checklist,
  ChecklistItem,
  ChecklistItemBacklink,
  ChecklistList,
  CreateChecklistInput,
  CreateChecklistItemInput,
  ReorderChecklistItemsInput,
  UpdateChecklistInput,
  UpdateChecklistItemInput,
} from "@/domain/checklist";
import type {
  ActivityList,
  Collection,
  CollectionList,
  CreateCollectionInput,
  SetCollectionMembersInput,
  UpdateCollectionInput,
} from "@/domain/collections";
import type {
  AttachmentCleanupItem,
  AttachmentContentTicket,
  AttachmentParent,
  AttachmentServerDTO,
  AttachmentUploadIntentRequest,
  AttachmentUploadTicket,
} from "@/domain/workspace-attachments";

export interface NoteListOptions extends NoteListQuery {
  readonly limit?: number;
  readonly offset?: number;
}

export interface NotesRepository {
  list(query?: NoteListOptions, signal?: AbortSignal): Promise<NoteList>;
  get(id: UUID, signal?: AbortSignal): Promise<Note>;
  create(input: CreateNoteInput, options: MutationOptions): Promise<Note>;
  update(id: UUID, input: UpdateNoteInput): Promise<Note>;
  archive(id: UUID, input: ArchiveNoteInput): Promise<Note>;
  /**
   * Optional permanent deletion. Adapters that do not implement it (including
   * the accepted HTTP backend, which only exposes archive/restore) leave this
   * undefined so callers fail closed instead of simulating deletion.
   */
  delete?(id: UUID, input: DeleteNoteInput): Promise<void>;
}

export interface ChecklistListQuery {
  readonly status?: "active" | "archived" | "all";
  readonly limit?: number;
  readonly offset?: number;
}

export interface ChecklistRepository {
  list(query?: ChecklistListQuery, signal?: AbortSignal): Promise<ChecklistList>;
  get(id: UUID, signal?: AbortSignal): Promise<Checklist>;
  create(input: CreateChecklistInput, options: MutationOptions): Promise<ChecklistList["items"][number]>;
  update(id: UUID, input: UpdateChecklistInput): Promise<ChecklistList["items"][number]>;
  archive(id: UUID, expectedVersion: number): Promise<ChecklistList["items"][number]>;
  /**
   * Optional permanent deletion of the checklist and its items. Adapters that
   * do not implement it (including the accepted HTTP backend) leave this
   * undefined so callers never disguise archive as deletion.
   */
  delete?(id: UUID, expectedVersion: number): Promise<void>;
  createItem(
    checklistId: UUID,
    input: CreateChecklistItemInput,
    options: MutationOptions,
  ): Promise<ChecklistItem>;
  updateItem(id: UUID, input: UpdateChecklistItemInput): Promise<ChecklistItem>;
  archiveItem(id: UUID, expectedVersion: number): Promise<ChecklistItem>;
  reorder(checklistId: UUID, input: ReorderChecklistItemsInput): Promise<Checklist>;
  /**
   * Optional additive entity-scoped backlink lookup. Adapters with an indexed
   * association store return every active non-archived item linked to the
   * entity across all checklists in the active workspace. Adapters without it
   * are served by the workspace service's bounded paged fallback over
   * `list`/`get`, so existing implementations stay source-compatible.
   */
  listItemBacklinks?(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ChecklistItemBacklink[]>;
}

export interface CollectionListQuery {
  readonly status?: "active" | "archived" | "all";
  readonly limit?: number;
  readonly offset?: number;
}

export interface CollectionRepository {
  list(query?: CollectionListQuery, signal?: AbortSignal): Promise<CollectionList>;
  get(id: UUID, signal?: AbortSignal): Promise<Collection>;
  create(input: CreateCollectionInput, options: MutationOptions): Promise<Collection>;
  update(id: UUID, input: UpdateCollectionInput): Promise<Collection>;
  setMembers(id: UUID, input: SetCollectionMembersInput): Promise<Collection>;
  archive(id: UUID, expectedVersion: number): Promise<Collection>;
}

export interface ActivityRepository {
  list(
    query?: { entityType?: string; entityId?: UUID; limit?: number; offset?: number },
    signal?: AbortSignal,
  ): Promise<ActivityList>;
}

export interface AttachmentService {
  list(parent: AttachmentParent, signal?: AbortSignal): Promise<AttachmentServerDTO[]>;
  createUploadTicket(input: AttachmentUploadIntentRequest): Promise<AttachmentUploadTicket>;
  finalize(id: UUID): Promise<AttachmentServerDTO>;
  fail(id: UUID): Promise<AttachmentServerDTO>;
  content(id: UUID): Promise<AttachmentContentTicket>;
  remove(id: UUID): Promise<void>;
  cleanup(limit?: number): Promise<{
    processed: number;
    completed: number;
    failed: number;
  }>;
  listCleanup(limit?: number): Promise<AttachmentCleanupItem[]>;
  /**
   * Optional direct-upload seam. The mock adapter stores the bytes behind the
   * issued ticket; a future HTTP adapter uploads to the signed ticket URL or
   * implements this method. Finalization still performs authoritative
   * validation of size, MIME signature and lifecycle state.
   */
  upload?(ticket: AttachmentUploadTicket, blob: Blob): Promise<void>;
  /**
   * Optional binary read for local previews. Production reads content through
   * the short-lived authorized ticket returned by `content`.
   */
  readBytes?(id: UUID): Promise<Blob>;
}
