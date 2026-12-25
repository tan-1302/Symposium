import type { GenerationJob } from "@/server/generation/job-service";

const ACTIVE_STATES = new Set([
  "queued",
  "retrieving",
  "generating",
  "validating",
  "publishing",
  "retry_wait",
]);

export interface GenerationJobDto {
  readonly id: string;
  readonly state: string;
  readonly operation: string;
  readonly target: { readonly type: "observation" | "connection"; readonly id: string } | null;
  readonly result: { readonly type: "observation" | "connection"; readonly id: string } | null;
  readonly safeErrorCode: string | null;
  readonly retryable: boolean;
  readonly updatedAt: string;
  readonly createdAt: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly cacheHit: boolean;
}

function entityRef(
  type: "observation" | "connection" | null,
  id: string | null,
): { readonly type: "observation" | "connection"; readonly id: string } | null {
  return type && id ? { type, id } : null;
}

/**
 * Browser-safe generation job projection. Contains lifecycle metadata only:
 * never prompts, request payloads, provider output, Stage 1/2 content or secrets.
 */
export function toGenerationJobDto(job: GenerationJob): GenerationJobDto {
  const retryable = ACTIVE_STATES.has(job.state)
    ? true
    : (job.state === "failed" || job.state === "cancelled") &&
      job.attempt < job.maxAttempts;
  return {
    id: job.id,
    state: job.state,
    operation: job.operation,
    target: entityRef(job.targetEntityType, job.targetEntityId),
    result: entityRef(job.resultEntityType, job.resultEntityId),
    safeErrorCode: job.safeErrorCode,
    retryable,
    updatedAt: job.updatedAt.toISOString(),
    createdAt: job.createdAt.toISOString(),
    attempt: Math.max(1, job.attempt),
    maxAttempts: job.maxAttempts,
    cacheHit: false,
  };
}
