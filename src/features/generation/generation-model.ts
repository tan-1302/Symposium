import type { EntityRef } from "@/domain/contracts";
import {
  isGenerationJobActive,
  isGenerationJobAdvancing,
  type GenerationCacheStatus,
  type GenerationFailureCode,
  type GenerationJobDTO,
  type GenerationJobState,
  type GenerationOperation,
} from "@/domain/generation";

export const generationPhaseSteps: readonly {
  readonly state: GenerationJobState;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    state: "queued",
    label: "Queued",
    description: "Waiting to start the simulated local job.",
  },
  {
    state: "retrieving",
    label: "Preparing sources",
    description: "Loading deterministic demonstration material.",
  },
  {
    state: "generating",
    label: "Generating research",
    description: "Assembling the Stage 1 investigation and locked Stage 2 solution.",
  },
  {
    state: "validating",
    label: "Validating content",
    description: "Checking the approved structured content schemas and source rules.",
  },
  {
    state: "publishing",
    label: "Publishing revision",
    description: "Atomically publishing the immutable revision and its sources.",
  },
  {
    state: "succeeded",
    label: "Completed",
    description: "The research revision is published and ready to investigate.",
  },
];

export const generationStateLabels: Record<GenerationJobState, string> = {
  queued: "Queued",
  retrieving: "Preparing local demo sources",
  generating: "Generating structured research",
  validating: "Validating structured content",
  publishing: "Publishing immutable revision",
  retry_wait: "Retry required",
  succeeded: "Completed",
  failed: "Generation failed",
  cancelled: "Cancelled",
};

const failureDetails: Record<
  string,
  { readonly title: string; readonly message: string }
> = {
  fixture_unavailable: {
    title: "No simulated fixture is available",
    message:
      "This demo only generates research from curated local demonstration fixtures. It does not invent factual research for unsupported topics or relationships.",
  },
  invalid_content: {
    title: "Generated content failed validation",
    message:
      "Nothing was published. The simulated fixture did not pass the approved structured content checks.",
  },
  cache_unavailable: {
    title: "Cached result is unavailable",
    message:
      "The cached simulated result could not be validated or is no longer compatible. Nothing was published; start a new generation from the current state.",
  },
  stale_entity: {
    title: "The entity changed during generation",
    message:
      "Outdated research was rejected so it cannot replace current knowledge. Existing revisions and personal research were preserved. Regenerate from the current state.",
  },
  membership_changed: {
    title: "Connection membership changed during generation",
    message:
      "The generated relationship research no longer matches the canonical membership. It was not published. Existing revisions and personal research were preserved. Regenerate from the current state.",
  },
  entity_archived: {
    title: "The entity was archived during generation",
    message:
      "Archived knowledge cannot activate new research. Nothing was republished; existing revisions and personal research were preserved.",
  },
  publication_failed: {
    title: "Publication failed",
    message:
      "The publication transaction was rolled back. No partial revision, source association or active pointer was left behind.",
  },
  simulated_transient: {
    title: "Simulated temporary failure",
    message:
      "The simulated provider interrupted this attempt. Your existing research is unchanged; retry when ready.",
  },
  cancelled: {
    title: "Generation cancelled",
    message:
      "The job was cancelled before publication. No revision was created or changed.",
  },
  retry_exhausted: {
    title: "Retry limit reached",
    message:
      "This job used all available attempts. Start a new generation from the current entity state.",
  },
};

export function generationFailureTitle(code: string | null): string {
  return (
    (code && failureDetails[code]?.title) ?? "Generation did not complete"
  );
}

export function generationFailureMessage(code: string | null): string {
  return (
    (code && failureDetails[code]?.message) ??
    "The generation job could not complete. Existing research and personal notes were preserved."
  );
}

export function isKnownFailureCode(
  code: string | null,
): code is GenerationFailureCode | null {
  return code === null || code in failureDetails;
}

export function generationStepIndex(state: GenerationJobState): number {
  const index = generationPhaseSteps.findIndex((step) => step.state === state);
  if (index >= 0) return index;
  switch (state) {
    case "retry_wait":
      return 2;
    case "failed":
      return 3;
    case "cancelled":
      return 0;
    default:
      return 0;
  }
}

export function generationProgressPercent(
  state: GenerationJobState,
): number | null {
  if (state === "failed" || state === "cancelled") return null;
  switch (state) {
    case "queued":
      return 12;
    case "retrieving":
      return 30;
    case "generating":
      return 52;
    case "validating":
      return 72;
    case "publishing":
      return 90;
    case "succeeded":
      return 100;
    case "retry_wait":
      return 52;
    default:
      return null;
  }
}

export function generationProgressLabel(state: GenerationJobState): string {
  const percent = generationProgressPercent(state);
  const label = generationStateLabels[state];
  return percent === null ? label : `${label} · ${percent}%`;
}

export function operationForTarget(
  target: EntityRef,
  existingRevision: boolean,
): GenerationOperation {
  if (existingRevision) return "refresh";
  return target.type === "observation" ? "observation" : "connection";
}

export function canCancelGenerationJob(job: GenerationJobDTO | null): boolean {
  return Boolean(job && isGenerationJobActive(job.state));
}

export function canRetryGenerationJob(job: GenerationJobDTO | null): boolean {
  if (!job) return false;
  return (
    job.state === "retry_wait" ||
    (job.state === "failed" && job.retryable)
  );
}

export function isJobPolling(job: GenerationJobDTO | null): boolean {
  return Boolean(job && isGenerationJobAdvancing(job.state));
}

export function isJobActive(job: GenerationJobDTO | null): boolean {
  return Boolean(job && isGenerationJobActive(job.state));
}

export function cacheStatusLabel(
  status: GenerationCacheStatus | null | undefined,
): string | null {
  switch (status) {
    case "hit":
      return "Cache hit · reused validated result";
    case "miss":
      return "Cache miss";
    case "bypass":
      return "Cache bypassed · regeneration";
    case "invalidated":
      return "Cache invalidated · inputs changed";
    case "incompatible":
      return "Cached result incompatible · fresh generation";
    case "unavailable":
      return "Cached result unavailable · fresh generation";
    default:
      return null;
  }
}

export function formatQuotaResetUtc(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "next UTC day";
  return `${parsed.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function safeProvenanceLabel(
  provenance: Readonly<Record<string, string>> | null | undefined,
): string | null {
  if (!provenance) return null;
  const parts: string[] = [];
  if (provenance.source) parts.push(provenance.source);
  if (provenance.generator) parts.push(provenance.generator);
  if (provenance.promptVersion && !provenance.generator) {
    parts.push(provenance.promptVersion);
  }
  if (provenance.fixtureKey) parts.push(provenance.fixtureKey);
  if (provenance.cacheStatus) {
    parts.push(`cache:${provenance.cacheStatus}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
