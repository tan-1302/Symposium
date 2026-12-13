import type { EntityRef, UUID } from "@/domain/contracts";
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
    signal?: AbortSignal,
  ): Promise<ResearchEntry>;
  updateEntry(
    id: UUID,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry>;
  deleteEntry(id: UUID, signal?: AbortSignal): Promise<void>;
}
