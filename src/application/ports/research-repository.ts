import type {
  EntityRef,
  MutationOptions,
  UUID,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import type {
  CreateResearchEntryInput,
  ResearchCreationResolution,
  ResearchEntry,
  ResearchEntryList,
  UpdateResearchEntryInput,
} from "@/domain/research";

export interface ResearchRepository {
  listEntries(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntry[]>;
  listEntriesWithStatus(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntryList>;
  createEntry(
    input: CreateResearchEntryInput,
    options: MutationOptions,
  ): Promise<ResearchEntry>;
  /**
   * Authorized lookup of a workspace/user-scoped `create:research` idempotency
   * key. Used only to recover a committed creation whose response was lost;
   * it never creates, deletes or rotates keys.
   */
  resolveCreateEntry(
    idempotencyKey: string,
  ): Promise<ResearchCreationResolution>;
  updateEntry(
    id: UUID,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry>;
  deleteEntry(id: UUID, options: VersionedDeleteOptions): Promise<void>;
}
