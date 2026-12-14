import type {
  EntityRef,
  MutationOptions,
  UUID,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import type {
  CreateResearchEntryInput,
  ResearchEntry,
  UpdateResearchEntryInput,
} from "@/domain/research";

export interface ResearchRepository {
  listEntries(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntry[]>;
  createEntry(
    input: CreateResearchEntryInput,
    options: MutationOptions,
  ): Promise<ResearchEntry>;
  updateEntry(
    id: UUID,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry>;
  deleteEntry(id: UUID, options: VersionedDeleteOptions): Promise<void>;
}
