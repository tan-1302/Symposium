import {
  SymposiumError,
  type EntityRef,
  type MutationOptions,
  type UUID,
} from "@/domain/contracts";
import type {
  ActivityList,
  Collection,
  CollectionList,
  CreateCollectionInput,
  SetCollectionMembersInput,
  UpdateCollectionInput,
} from "@/domain/collections";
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
  ArchiveNoteInput,
  CreateNoteInput,
  Note,
  NoteList,
  NoteListQuery,
  UpdateNoteInput,
} from "@/domain/notes";
import type {
  AttachmentCleanupItem,
  AttachmentContentTicket,
  AttachmentParent,
  AttachmentServerDTO,
  AttachmentUploadIntentRequest,
  AttachmentUploadTicket,
} from "@/domain/workspace-attachments";

import type {
  ActivityRepository,
  AttachmentService,
  ChecklistListQuery,
  ChecklistRepository,
  CollectionListQuery,
  CollectionRepository,
  NotesRepository,
} from "@/application/ports/workspace-repositories";
import type { AppSession } from "@/domain/identity";

export interface WorkspaceServicePorts {
  readonly session: AppSession;
  readonly notes: NotesRepository;
  readonly checklists: ChecklistRepository;
  readonly collections: CollectionRepository;
  readonly activity: ActivityRepository;
  readonly attachments: AttachmentService;
}

export interface WorkspaceServiceApi {
  readonly session: AppSession;
  listNotes(query?: NoteListQuery, signal?: AbortSignal): Promise<NoteList>;
  getNote(id: UUID, signal?: AbortSignal): Promise<Note>;
  createNote(input: CreateNoteInput, options: MutationOptions): Promise<Note>;
  updateNote(id: UUID, input: UpdateNoteInput): Promise<Note>;
  archiveNote(id: UUID, input: ArchiveNoteInput): Promise<Note>;

  listChecklists(
    query?: ChecklistListQuery,
    signal?: AbortSignal,
  ): Promise<ChecklistList>;
  getChecklist(id: UUID, signal?: AbortSignal): Promise<Checklist>;
  createChecklist(
    input: CreateChecklistInput,
    options: MutationOptions,
  ): Promise<ChecklistList["items"][number]>;
  updateChecklist(
    id: UUID,
    input: UpdateChecklistInput,
  ): Promise<ChecklistList["items"][number]>;
  archiveChecklist(
    id: UUID,
    expectedVersion: number,
  ): Promise<ChecklistList["items"][number]>;
  createChecklistItem(
    checklistId: UUID,
    input: CreateChecklistItemInput,
    options: MutationOptions,
  ): Promise<ChecklistItem>;
  updateChecklistItem(
    id: UUID,
    input: UpdateChecklistItemInput,
  ): Promise<ChecklistItem>;
  archiveChecklistItem(id: UUID, expectedVersion: number): Promise<ChecklistItem>;
  reorderChecklistItems(
    checklistId: UUID,
    input: ReorderChecklistItemsInput,
  ): Promise<Checklist>;
  /**
   * Complete entity-scoped checklist backlinks for the active workspace.
   * Uses an adapter's indexed association lookup when available and otherwise
   * pages through the established checklist list/detail contracts without
   * applying an arbitrary prefix to the result set.
   */
  listEntityChecklistBacklinks(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ChecklistItemBacklink[]>;

  listCollections(
    query?: CollectionListQuery,
    signal?: AbortSignal,
  ): Promise<CollectionList>;
  getCollection(id: UUID, signal?: AbortSignal): Promise<Collection>;
  createCollection(
    input: CreateCollectionInput,
    options: MutationOptions,
  ): Promise<Collection>;
  updateCollection(id: UUID, input: UpdateCollectionInput): Promise<Collection>;
  setCollectionMembers(
    id: UUID,
    input: SetCollectionMembersInput,
  ): Promise<Collection>;
  archiveCollection(id: UUID, expectedVersion: number): Promise<Collection>;

  listActivity(
    query?: {
      entityType?: string;
      entityId?: UUID;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal,
  ): Promise<ActivityList>;

  listAttachments(
    parent: AttachmentParent,
    signal?: AbortSignal,
  ): Promise<AttachmentServerDTO[]>;
  createAttachmentUpload(
    input: AttachmentUploadIntentRequest,
  ): Promise<AttachmentUploadTicket>;
  uploadAttachment(ticket: AttachmentUploadTicket, blob: Blob): Promise<void>;
  finalizeAttachment(id: UUID): Promise<AttachmentServerDTO>;
  failAttachment(id: UUID): Promise<AttachmentServerDTO>;
  readAttachmentContent(id: UUID): Promise<AttachmentContentTicket>;
  readAttachmentBytes(id: UUID): Promise<Blob>;
  removeAttachment(id: UUID): Promise<void>;
  cleanupAttachments(limit?: number): Promise<{
    processed: number;
    completed: number;
    failed: number;
  }>;
  listAttachmentCleanup(limit?: number): Promise<AttachmentCleanupItem[]>;
}

const BACKLINK_PAGE_SIZE = 100;

function sortBacklinks(
  backlinks: readonly ChecklistItemBacklink[],
): ChecklistItemBacklink[] {
  return [...backlinks].sort((a, b) => {
    const byUpdated = b.item.updatedAt.localeCompare(a.item.updatedAt);
    return byUpdated !== 0 ? byUpdated : a.item.id.localeCompare(b.item.id);
  });
}

async function collectPagedChecklistBacklinks(
  repository: ChecklistRepository,
  entityRef: EntityRef,
  signal?: AbortSignal,
): Promise<ChecklistItemBacklink[]> {
  const matches: ChecklistItemBacklink[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (;;) {
    const page = await repository.list(
      { status: "all", limit: BACKLINK_PAGE_SIZE, offset },
      signal,
    );
    for (const summary of page.items) {
      const checklist = await repository.get(summary.id, signal);
      for (const item of checklist.items) {
        if (item.archivedAt !== null) continue;
        const linked = item.entities.some(
          (ref) => ref.type === entityRef.type && ref.id === entityRef.id,
        );
        if (!linked) continue;
        const key = `${checklist.id}:${item.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        matches.push({
          checklistId: checklist.id,
          checklistTitle: checklist.title,
          checklistStatus: checklist.status,
          checklistVersion: checklist.version,
          item,
        });
      }
    }
    offset += page.items.length;
    if (page.items.length === 0 || offset >= page.total) break;
  }
  return sortBacklinks(matches);
}

export function createWorkspaceService(
  ports: WorkspaceServicePorts,
): WorkspaceServiceApi {
  return {
    session: ports.session,
    listNotes: (query, signal) => ports.notes.list(query ?? {}, signal),
    getNote: (id, signal) => ports.notes.get(id, signal),
    createNote: (input, options) => ports.notes.create(input, options),
    updateNote: (id, input) => ports.notes.update(id, input),
    archiveNote: (id, input) => ports.notes.archive(id, input),

    listChecklists: (query, signal) => ports.checklists.list(query ?? {}, signal),
    getChecklist: (id, signal) => ports.checklists.get(id, signal),
    createChecklist: (input, options) => ports.checklists.create(input, options),
    updateChecklist: (id, input) => ports.checklists.update(id, input),
    archiveChecklist: (id, expectedVersion) =>
      ports.checklists.archive(id, expectedVersion),
    createChecklistItem: (checklistId, input, options) =>
      ports.checklists.createItem(checklistId, input, options),
    updateChecklistItem: (id, input) =>
      ports.checklists.updateItem(id, input),
    archiveChecklistItem: (id, expectedVersion) =>
      ports.checklists.archiveItem(id, expectedVersion),
    reorderChecklistItems: (checklistId, input) =>
      ports.checklists.reorder(checklistId, input),
    listEntityChecklistBacklinks: (entityRef, signal) =>
      ports.checklists.listItemBacklinks
        ? ports.checklists.listItemBacklinks(entityRef, signal)
        : collectPagedChecklistBacklinks(ports.checklists, entityRef, signal),

    listCollections: (query, signal) =>
      ports.collections.list(query ?? {}, signal),
    getCollection: (id, signal) => ports.collections.get(id, signal),
    createCollection: (input, options) =>
      ports.collections.create(input, options),
    updateCollection: (id, input) => ports.collections.update(id, input),
    setCollectionMembers: (id, input) => ports.collections.setMembers(id, input),
    archiveCollection: (id, expectedVersion) =>
      ports.collections.archive(id, expectedVersion),

    listActivity: (query, signal) => ports.activity.list(query ?? {}, signal),

    listAttachments: (parent, signal) => ports.attachments.list(parent, signal),
    createAttachmentUpload: (input) =>
      ports.attachments.createUploadTicket(input),
    uploadAttachment: async (ticket, blob) => {
      if (ports.attachments.upload) {
        await ports.attachments.upload(ticket, blob);
        return;
      }
      if (/^https?:\/\//i.test(ticket.signedUrl)) {
        const response = await fetch(ticket.signedUrl, {
          method: "PUT",
          body: blob,
          headers: { "content-type": ticket.attachment.mime },
        });
        if (!response.ok) {
          throw new SymposiumError(
            "transient",
            "The attachment upload could not be completed. Please try again.",
          );
        }
        return;
      }
      throw new SymposiumError(
        "unsupported",
        "Direct attachment upload is not available for this adapter.",
      );
    },
    finalizeAttachment: (id) => ports.attachments.finalize(id),
    failAttachment: (id) => ports.attachments.fail(id),
    readAttachmentContent: (id) => ports.attachments.content(id),
    readAttachmentBytes: async (id) => {
      if (!ports.attachments.readBytes) {
        throw new SymposiumError(
          "unsupported",
          "Attachment binary preview is not available for this adapter.",
        );
      }
      return ports.attachments.readBytes(id);
    },
    removeAttachment: (id) => ports.attachments.remove(id),
    cleanupAttachments: (limit) => ports.attachments.cleanup(limit),
    listAttachmentCleanup: (limit) => ports.attachments.listCleanup(limit),
  };
}
