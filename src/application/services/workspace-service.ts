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
  DeleteNoteInput,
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

import {
  isListConsistencyError,
  ListConsistencyError,
  stableSerialize,
  traverseConsistentList,
} from "./list-consistency";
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
  /**
   * Whether the connected adapter supports genuine permanent deletion.
   * HTTP mode stays false until the backend adds delete RPCs; the UI never
   * substitutes archive for deletion.
   */
  readonly permanentDeletion: {
    readonly notes: boolean;
    readonly checklists: boolean;
  };
  listNotes(query?: NoteListQuery, signal?: AbortSignal): Promise<NoteList>;
  getNote(id: UUID, signal?: AbortSignal): Promise<Note>;
  createNote(input: CreateNoteInput, options: MutationOptions): Promise<Note>;
  updateNote(id: UUID, input: UpdateNoteInput): Promise<Note>;
  archiveNote(id: UUID, input: ArchiveNoteInput): Promise<Note>;
  deleteNote(id: UUID, input: DeleteNoteInput): Promise<void>;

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
  deleteChecklist(id: UUID, expectedVersion: number): Promise<void>;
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
const BACKLINK_STABLE_PASS_PAIRS = 2;
const CHECKLIST_BACKLINK_CONFLICT_MESSAGE =
  "Checklist backlinks changed while loading. Retry to load a consistent result.";

function sortBacklinks(
  backlinks: readonly ChecklistItemBacklink[],
): ChecklistItemBacklink[] {
  return [...backlinks].sort((a, b) => {
    const byUpdated = b.item.updatedAt.localeCompare(a.item.updatedAt);
    return byUpdated !== 0 ? byUpdated : a.item.id.localeCompare(b.item.id);
  });
}

interface BacklinkPassAccumulator {
  readonly details: Map<string, string>;
  readonly matches: ChecklistItemBacklink[];
  readonly seen: Set<string>;
}

interface BacklinkPassResult {
  readonly revision: number | null;
  readonly details: Map<string, string>;
  readonly matches: ChecklistItemBacklink[];
}

async function runChecklistBacklinkPass(
  repository: ChecklistRepository,
  entityRef: EntityRef,
  signal?: AbortSignal,
): Promise<BacklinkPassResult> {
  const traversal = await traverseConsistentList<
    ChecklistList["items"][number],
    ChecklistList,
    BacklinkPassAccumulator
  >({
    pageSize: BACKLINK_PAGE_SIZE,
    signal,
    maxAttempts: 1,
    fetchPage: (offset, limit, pageSignal) =>
      repository.list(
        { status: "all", limit, offset },
        pageSignal ?? signal,
      ),
    createResult: () => ({
      details: new Map<string, string>(),
      matches: [],
      seen: new Set<string>(),
    }),
    visitPage: async (accumulator, summaries, pageSignal) => {
      for (const summary of summaries) {
        const checklist = await repository.get(
          summary.id,
          pageSignal ?? signal,
        );
        accumulator.details.set(
          checklist.id,
          stableSerialize({ summary, checklist }),
        );
        for (const item of checklist.items) {
          if (item.archivedAt !== null) continue;
          const linked = item.entities.some(
            (ref) => ref.type === entityRef.type && ref.id === entityRef.id,
          );
          if (!linked) continue;
          const key = `${checklist.id}:${item.id}`;
          if (accumulator.seen.has(key)) continue;
          accumulator.seen.add(key);
          accumulator.matches.push({
            checklistId: checklist.id,
            checklistTitle: checklist.title,
            checklistStatus: checklist.status,
            checklistVersion: checklist.version,
            item,
          });
        }
      }
    },
  });
  return {
    revision: traversal.revision,
    details: traversal.value.details,
    matches: traversal.value.matches,
  };
}

function detailSnapshotsEqual(
  left: ReadonlyMap<string, string>,
  right: ReadonlyMap<string, string>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [id, fingerprint] of left) {
    if (right.get(id) !== fingerprint) return false;
  }
  return true;
}

/**
 * Fallback traversal for adapters without an indexed entity-backlink lookup.
 *
 * Consistency guarantee: two complete passes over the revision-validated
 * checklist pages must agree on the authoritative dataset revision and on the
 * full detail fingerprint (checklist header + active items/entity links) of
 * every checklist. Any concurrent header/order/membership/link mutation causes
 * a bounded restart; continuous mutation or permanent instability surfaces
 * ListConsistencyError instead of returning a partial or false-empty result.
 * Repository errors propagate immediately.
 */
async function collectPagedChecklistBacklinks(
  repository: ChecklistRepository,
  entityRef: EntityRef,
  signal?: AbortSignal,
): Promise<ChecklistItemBacklink[]> {
  for (let attempt = 0; attempt < BACKLINK_STABLE_PASS_PAIRS; attempt += 1) {
    try {
      const firstPass = await runChecklistBacklinkPass(
        repository,
        entityRef,
        signal,
      );
      const secondPass = await runChecklistBacklinkPass(
        repository,
        entityRef,
        signal,
      );
      if (
        firstPass.revision === secondPass.revision &&
        detailSnapshotsEqual(firstPass.details, secondPass.details)
      ) {
        return sortBacklinks(secondPass.matches);
      }
      throw new ListConsistencyError(CHECKLIST_BACKLINK_CONFLICT_MESSAGE);
    } catch (error) {
      if (!isListConsistencyError(error) || signal?.aborted) throw error;
      if (attempt === BACKLINK_STABLE_PASS_PAIRS - 1) throw error;
    }
  }
  throw new ListConsistencyError(CHECKLIST_BACKLINK_CONFLICT_MESSAGE);
}

function unsupportedPermanentDeletion(entity: "note" | "checklist"): never {
  throw new SymposiumError(
    "unsupported",
    `Permanent ${entity} deletion is not supported by the connected API backend. Use Archive to keep a recoverable copy.`,
  );
}

export function createWorkspaceService(
  ports: WorkspaceServicePorts,
): WorkspaceServiceApi {
  return {
    session: ports.session,
    permanentDeletion: {
      notes: typeof ports.notes.delete === "function",
      checklists: typeof ports.checklists.delete === "function",
    },
    listNotes: (query, signal) => ports.notes.list(query ?? {}, signal),
    getNote: (id, signal) => ports.notes.get(id, signal),
    createNote: (input, options) => ports.notes.create(input, options),
    updateNote: (id, input) => ports.notes.update(id, input),
    archiveNote: (id, input) => ports.notes.archive(id, input),
    deleteNote: async (id, input) => {
      if (!ports.notes.delete) unsupportedPermanentDeletion("note");
      await ports.notes.delete(id, input);
    },

    listChecklists: (query, signal) => ports.checklists.list(query ?? {}, signal),
    getChecklist: (id, signal) => ports.checklists.get(id, signal),
    createChecklist: (input, options) => ports.checklists.create(input, options),
    updateChecklist: (id, input) => ports.checklists.update(id, input),
    archiveChecklist: (id, expectedVersion) =>
      ports.checklists.archive(id, expectedVersion),
    deleteChecklist: async (id, expectedVersion) => {
      if (!ports.checklists.delete) unsupportedPermanentDeletion("checklist");
      await ports.checklists.delete(id, expectedVersion);
    },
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
