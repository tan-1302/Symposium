import type { MutationOptions, UUID } from "@/domain/contracts";
import type {
  AiAvailabilityDTO,
  CreateGenerationJobInput,
  GenerationJobDTO,
  GenerationJobFilter,
} from "@/domain/generation";
import type { GenerationQuotaDTO } from "@/domain/quota";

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
  /** Simulated safe allowance summary for the current actor/workspace. */
  getQuota(signal?: AbortSignal): Promise<GenerationQuotaDTO>;
  /** Live API-mode provider/credential/usage-policy availability summary. */
  getAvailability?(signal?: AbortSignal): Promise<AiAvailabilityDTO>;
}
