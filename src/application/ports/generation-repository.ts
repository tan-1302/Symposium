import type { MutationOptions, UUID } from "@/domain/contracts";
import type {
  CreateGenerationJobInput,
  GenerationJobDTO,
  GenerationJobFilter,
} from "@/domain/generation";

/**
 * Adapter-neutral generation boundary. FE-06 implements this port with a
 * deterministic IndexedDB-backed simulation; future AI milestones can replace
 * the adapter without changing workspace components or application services.
 */
export interface GenerationRepository {
  createJob(
    input: CreateGenerationJobInput,
    options: MutationOptions,
  ): Promise<GenerationJobDTO>;
  getJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO>;
  listJobs(
    filter?: GenerationJobFilter,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO[]>;
  cancelJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO>;
  retryJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO>;
}
