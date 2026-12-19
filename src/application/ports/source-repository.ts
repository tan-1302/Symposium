import type { EntityRef } from "@/domain/contracts";
import type { ManualSourceDTO, ManualSourceInput } from "@/domain/sources";

export interface SourceRepository {
  listManualSources(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ManualSourceDTO[]>;
  createManualSource(
    entityRef: EntityRef,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO>;
  updateManualSource(
    linkKey: string,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO>;
  unlinkManualSource(linkKey: string): Promise<void>;
}
