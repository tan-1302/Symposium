"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  Circle,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Square,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import type { EntityRef } from "@/domain/contracts";
import { isSimulatedQuotaExhaustedError } from "@/domain/quota";
import {
  DEFAULT_AI_MODEL,
  type AiProviderAvailability,
  type GenerationJobDTO,
  type GenerationOperation,
} from "@/domain/generation";

import {
  apiGenerationPhaseSteps,
  apiGenerationProgressLabel,
  apiGenerationStateLabels,
  apiGenerationStepIndex,
  cacheStatusLabel,
  canCancelGenerationJob,
  canRetryGenerationJob,
  formatQuotaResetUtc,
  generationFailureMessage,
  generationFailureTitle,
  generationPhaseSteps,
  generationProgressLabel,
  generationProgressPercent,
  generationStateLabels,
  generationStepIndex,
  isJobActive,
  operationForTarget,
} from "@/features/generation/generation-model";
import {
  useCancelGenerationJob,
  useEntityGenerationJobs,
  useGenerationAvailability,
  useGenerationJob,
  useGenerationQuota,
  useResetSimulatedQuota,
  useRetryGenerationJob,
  useStartGeneration,
} from "@/features/generation/queries/generation-queries";
import { cn } from "@/lib/utils";

export interface GenerationPanelProps {
  entityRef: EntityRef;
  entityKind:
    | "observation"
    | "connection"
    | "self-observation"
    | "self-string";
  entityVersion: number;
  archived: boolean;
  hasExistingRevision: boolean;
  activeRevisionId: string | null;
  /** API-mode topic sent to the durable job request; ignored by the demo. */
  generationPrompt?: string;
  onRevisionPublished?: (job: GenerationJobDTO) => void;
}

function apiAvailabilitySummary(
  item: AiProviderAvailability | null,
): string {
  if (!item) {
    return "AI provider availability could not be determined. Check your Settings and retry.";
  }
  if (item.generationAvailable) {
    return "Groq is available through your personal credential. Requests use BYOK only; sponsored credentials are never selected silently.";
  }
  if (
    item.source === "sponsored" ||
    item.generationReason === "sponsored_generation_unavailable"
  ) {
    return "Sponsored Groq access is active, but sponsored generation is not supported yet and automatic fallback is disabled. Configure a personal Groq credential in Settings to generate research.";
  }
  switch (item.generationReason) {
    case "provider_disabled":
      return "The Groq provider is disabled by the administrator.";
    case "usage_policy_disabled":
      return "Generation is disabled by your current usage policy.";
    case "personal_credential_unavailable":
    case "sponsored_credential_unavailable":
      return "No usable personal Groq credential is configured. Add one in Settings to generate research.";
    case "sponsored_disabled":
    case "sponsorship_not_active":
      return "Sponsored access is unavailable. Configure a personal Groq credential and use BYOK.";
    default:
      return "Generation is not available for this account right now.";
  }
}

function operationLabel(
  operation: GenerationOperation,
  entityRef: EntityRef,
): string {
  if (operation === "refresh") return "Regenerate research";
  return entityRef.type === "observation"
    ? "Generate Observation research"
    : "Generate Connection research";
}

function jobStateTone(
  state: GenerationJobDTO["state"],
): "neutral" | "outline" | "solid" {
  if (state === "succeeded") return "solid";
  if (state === "failed" || state === "retry_wait") return "outline";
  return "neutral";
}

export function GenerationPanel({
  entityRef,
  entityKind,
  entityVersion,
  archived,
  hasExistingRevision,
  activeRevisionId,
  generationPrompt,
  onRevisionPublished,
}: GenerationPanelProps) {
  const isFormal =
    entityRef.type === "observation"
      ? entityKind === "observation"
      : entityKind === "connection";

  const runtime = useApplicationRuntime();
  const isApiMode = runtime.mode === "api";
  const jobsQuery = useEntityGenerationJobs(entityRef, isFormal);
  const availabilityQuery = useGenerationAvailability(isFormal);
  const quotaQuery = useGenerationQuota(isFormal);
  const quota = quotaQuery.data;
  const availability = availabilityQuery.data;
  const groqAvailability =
    availability?.providers.find((item) => item.provider === "groq") ?? null;
  const groqLimit =
    availability?.usage.limits.find((item) => item.provider === "groq") ?? null;
  const apiGenerationBlocked = Boolean(
    isApiMode &&
      (availabilityQuery.isPending ||
        availabilityQuery.isError ||
        !groqAvailability?.generationAvailable),
  );
  const apiPrompt = React.useMemo(() => {
    const provided = generationPrompt?.trim();
    if (provided) return provided;
    return entityRef.type === "observation"
      ? "Generate research for this observation."
      : "Generate research for this connection.";
  }, [generationPrompt, entityRef.type]);
  const resetQuotaMutation = useResetSimulatedQuota();
  const [confirmRegenerate, setConfirmRegenerate] = React.useState(false);
  const [regenerateError, setRegenerateError] = React.useState<string | null>(
    null,
  );
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [quotaBlocked, setQuotaBlocked] = React.useState(false);
  const pendingKeyRef = React.useRef<string | null>(null);
  const previousStateRef = React.useRef<{
    id: string;
    state: GenerationJobDTO["state"];
  } | null>(null);

  const startMutation = useStartGeneration(entityRef);
  const cancelMutation = useCancelGenerationJob(entityRef);
  const retryMutation = useRetryGenerationJob(entityRef);

  const mutationJob =
    startMutation.data ?? cancelMutation.data ?? retryMutation.data ?? null;
  const jobsList = jobsQuery.data ?? [];
  const activeFromList =
    jobsList.find((job) => isJobActive(job)) ?? null;
  const pendingNewJob =
    mutationJob &&
    isJobActive(mutationJob) &&
    !jobsList.some((job) => job.id === mutationJob.id)
      ? mutationJob
      : null;
  const activeJob = activeFromList ?? pendingNewJob;
  const polledJob = useGenerationJob(activeJob?.id ?? null);
  const displayedJob = activeJob
    ? polledJob.data?.id === activeJob.id
      ? polledJob.data
      : activeJob
    : (jobsList[0] ?? mutationJob ?? null);

  React.useEffect(() => {
    if (!displayedJob) {
      previousStateRef.current = null;
      return;
    }
    const previous = previousStateRef.current;
    if (
      previous &&
      previous.id === displayedJob.id &&
      previous.state !== "succeeded" &&
      displayedJob.state === "succeeded"
    ) {
      onRevisionPublished?.(displayedJob);
    }
    previousStateRef.current = {
      id: displayedJob.id,
      state: displayedJob.state,
    };
  }, [displayedJob, onRevisionPublished]);

  if (!isFormal) return null;

  const jobActive = isJobActive(displayedJob);
  const starting = startMutation.isPending;
  const cancelling = cancelMutation.isPending;
  const retrying = retryMutation.isPending;
  const operation = operationForTarget(entityRef, hasExistingRevision);
  const progressPercent = displayedJob
    ? generationProgressPercent(displayedJob.state)
    : null;
  const isFailed = isApiMode
    ? displayedJob?.state === "failed"
    : displayedJob?.state === "failed" ||
      displayedJob?.state === "retry_wait";
  const isCancelled = displayedJob?.state === "cancelled";
  const isSucceeded = displayedJob?.state === "succeeded";
  const isUnsupportedState =
    !isApiMode && displayedJob?.safeErrorCode === "fixture_unavailable";
  const canCancel = canCancelGenerationJob(displayedJob);
  const canRetry = isApiMode
    ? Boolean(
        displayedJob &&
          (displayedJob.state === "failed" ||
            displayedJob.state === "cancelled") &&
          displayedJob.retryable,
      )
    : canRetryGenerationJob(displayedJob);
  const isPollingError = polledJob.isError && !cancelling && !retrying;
  const activeStepIndex = displayedJob
    ? generationStepIndex(displayedJob.state)
    : -1;
  const apiActiveStepIndex = displayedJob
    ? apiGenerationStepIndex(displayedJob.state)
    : -1;
  const cacheStatus = displayedJob?.cacheStatus ?? null;
  const cacheStatusText = cacheStatusLabel(cacheStatus);
  const cacheHit = cacheStatus === "hit";
  const quotaExhausted = isApiMode
    ? false
    : Boolean((quota && !quota.canGenerate) || quotaBlocked);
  const quotaResetBlocked = Boolean(quota && quota.reserved > 0);
  const demoCanResetQuota = Boolean(
    runtime.capabilities.demo?.generation?.resetQuota,
  );
  const displayedStateLabel = displayedJob
    ? isApiMode
      ? (apiGenerationStateLabels[displayedJob.state] ??
        generationStateLabels[displayedJob.state])
      : generationStateLabels[displayedJob.state]
    : null;
  const displayedProgressLabel = displayedJob
    ? isApiMode
      ? apiGenerationProgressLabel(displayedJob.state)
      : generationProgressLabel(displayedJob.state)
    : null;

  async function handleResetQuota(): Promise<void> {
    setActionError(null);
    setRegenerateError(null);
    try {
      await resetQuotaMutation.mutateAsync();
      setQuotaBlocked(false);
    } catch (error) {
      setActionError(toUserMessage(error));
    }
  }

  async function requestGeneration(
    requestedOperation: GenerationOperation,
  ): Promise<void> {
    if (jobActive || starting || archived) return;
    if (isApiMode && apiGenerationBlocked) return;
    setActionError(null);
    setRegenerateError(null);
    setQuotaBlocked(false);
    const idempotencyKey =
      pendingKeyRef.current ?? crypto.randomUUID();
    pendingKeyRef.current = idempotencyKey;
    try {
      await startMutation.mutateAsync({
        input: {
          operation: requestedOperation,
          target: entityRef,
          expectedEntityVersion: entityVersion,
          ...(isApiMode
            ? {
                prompt: apiPrompt,
                model: availability?.defaultModel ?? DEFAULT_AI_MODEL,
                language: "en",
                providerMode: "byok" as const,
              }
            : {}),
        },
        idempotencyKey,
      });
      pendingKeyRef.current = null;
      setConfirmRegenerate(false);
    } catch (error) {
      setActionError(toUserMessage(error));
      setRegenerateError(toUserMessage(error));
      if (!isApiMode && isSimulatedQuotaExhaustedError(error)) {
        setQuotaBlocked(true);
      }
      if (
        !isSymposiumError(error) ||
        (error.code !== "transient" && error.code !== "internal")
      ) {
        pendingKeyRef.current = null;
      }
    }
  }

  async function cancelJob(): Promise<void> {
    if (!displayedJob || !canCancel) return;
    setActionError(null);
    try {
      await cancelMutation.mutateAsync(displayedJob.id);
    } catch (error) {
      setActionError(toUserMessage(error));
    }
  }

  async function retryJob(): Promise<void> {
    if (!displayedJob || !canRetry) return;
    setActionError(null);
    setRegenerateError(null);
    setQuotaBlocked(false);
    try {
      await retryMutation.mutateAsync(displayedJob.id);
    } catch (error) {
      setActionError(toUserMessage(error));
      if (!isApiMode && isSimulatedQuotaExhaustedError(error)) {
        setQuotaBlocked(true);
      }
    }
  }

  return (
    <div
      data-testid="generation-panel"
      data-generation-operation={operation}
      data-generation-existing-revision={hasExistingRevision ? "true" : "false"}
      className="glass-inset mb-8 rounded-2xl px-5 py-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="label-mono text-subtle-foreground">
              Research generation
            </span>
            {isApiMode ? (
              <Badge tone="outline">Groq · durable backend job</Badge>
            ) : (
              <Badge tone="outline">Simulated demo · no external provider</Badge>
            )}
          </div>
          <p className="mt-2 max-w-[70ch] text-ui leading-relaxed text-muted-foreground">
            {isApiMode
              ? hasExistingRevision
                ? "Regenerate research using your personal Groq credential. The durable worker publishes a new immutable revision; previous revisions, sources, reveal records, membership snapshots and personal research remain preserved. The new revision begins locked."
                : "Generate a Stage 1 investigation and a Stage 2 solution with Groq through the durable backend queue. Both stages are validated together; Stage 2 is stored with the revision and stays locked until you explicitly reveal it."
              : hasExistingRevision
                ? "Regenerate research from deterministic local demonstration fixtures. A new immutable revision will be published; previous revisions, sources, reveal records, membership snapshots and personal research remain preserved. The new revision begins locked."
                : "Generate a Stage 1 investigation and a Stage 2 solution from deterministic local demonstration fixtures. Both stages are validated together; Stage 2 stays locked until you explicitly reveal it."}
          </p>
          <p className="mt-2 max-w-[70ch] text-ui-sm leading-relaxed text-subtle-foreground">
            {isApiMode
              ? "Requests are queued server-side and processed by a separate durable worker. Prompts, generated content and Stage 2 are never returned by job-status endpoints."
              : "Nothing leaves this browser and no external AI provider is called. Fixtures exist only for curated demonstration topics and relationships; unsupported entities report an accurate failure state instead of inventing research."}
          </p>
          <p
            data-testid="generation-honesty-note"
            className="mt-2 max-w-[70ch] text-ui-sm leading-relaxed text-subtle-foreground"
          >
            Generated explanations are model output, not externally verified
            facts. No external retrieval provider is used; source references and
            citations resolve only to manual sources you add yourself.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {archived ? (
            <Badge tone="outline">Archived · generation disabled</Badge>
          ) : null}
          {hasExistingRevision && activeRevisionId ? (
            <Badge tone="neutral">Current revision preserved</Badge>
          ) : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {isApiMode ? (
          <div
            data-testid="generation-availability"
            role="status"
            aria-live="polite"
            className="glass-inset w-full rounded-2xl px-4 py-3.5"
          >
            {availabilityQuery.isPending ? (
              <p className="text-ui-sm text-muted-foreground">
                Checking AI provider, credential and usage-policy availability…
              </p>
            ) : availabilityQuery.isError ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-ui-sm text-foreground">
                  AI availability could not be loaded:{" "}
                  {toUserMessage(availabilityQuery.error)}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void availabilityQuery.refetch()}
                >
                  <RefreshCw
                    className="size-4"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Retry availability
                </Button>
              </div>
            ) : availability ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        groqAvailability?.generationAvailable
                          ? "solid"
                          : "outline"
                      }
                    >
                      Groq generation
                    </Badge>
                    <span className="text-ui-sm font-medium text-foreground">
                      {groqAvailability?.generationAvailable
                        ? "Personal Groq credential ready"
                        : "Generation unavailable"}
                    </span>
                    {groqAvailability?.personalConfigured ? (
                      <Badge tone="neutral">Personal credential configured</Badge>
                    ) : (
                      <Badge tone="outline">No personal credential</Badge>
                    )}
                    {groqAvailability?.source === "sponsored" ? (
                      <Badge tone="outline">Sponsored access active</Badge>
                    ) : null}
                  </div>
                  {groqLimit ? (
                    <span className="numeric text-caption text-subtle-foreground">
                      Limits: {groqLimit.dailyUnits} units/day ·{" "}
                      {groqLimit.monthlyUnits} units/month ·{" "}
                      {groqLimit.concurrencyLimit} concurrent
                    </span>
                  ) : null}
                </div>
                <p className="mt-1.5 max-w-[78ch] text-ui-sm leading-relaxed text-subtle-foreground">
                  {apiAvailabilitySummary(groqAvailability)}
                </p>
                {groqLimit && !groqLimit.enabled ? (
                  <p className="mt-1.5 max-w-[78ch] text-ui-sm leading-relaxed text-subtle-foreground">
                    Generation is disabled by the current usage policy.
                  </p>
                ) : null}
                <p className="mt-1.5 max-w-[78ch] text-ui-sm leading-relaxed text-subtle-foreground">
                  Configured usage limits are authoritative and enforced by the
                  backend. Live usage counters are not exposed by the backend
                  yet, and worker health is not exposed by the API; queued jobs
                  wait for the durable worker.
                </p>
              </>
            ) : null}
          </div>
        ) : (
        <div
          data-testid="generation-quota"
          data-quota-state={
            quota
              ? quota.state
              : quotaQuery.isError
                ? "unavailable"
                : "loading"
          }
          data-quota-remaining={quota ? String(quota.remaining) : ""}
          data-quota-allowance={quota ? String(quota.allowance) : ""}
          data-quota-used={quota ? String(quota.used) : ""}
          data-quota-reserved={quota ? String(quota.reserved) : ""}
          data-quota-reset-at={quota?.resetsAt ?? ""}
          role="status"
          aria-live="polite"
          className="glass-inset w-full rounded-2xl px-4 py-3.5"
        >
          {quotaQuery.isPending ? (
            <p className="text-ui-sm text-muted-foreground">
              Loading simulated demo allowance…
            </p>
          ) : quotaQuery.isError && !quota ? (
            <p className="text-ui-sm text-muted-foreground">
              Simulated demo allowance is unavailable right now. Generation
              enforcement still runs in the demo repository.
            </p>
          ) : quota ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="outline">Simulated demo quota</Badge>
                  <span className="text-ui-sm font-medium text-foreground">
                    {quota.state === "exhausted"
                      ? "Simulated demo allowance exhausted"
                      : `${quota.remaining} of ${quota.allowance} remaining`}
                  </span>
                  {quota.state === "approaching" ? (
                    <Badge tone="neutral">Approaching limit</Badge>
                  ) : null}
                  {quota.state === "exhausted" ? (
                    <Badge tone="neutral">Exhausted</Badge>
                  ) : null}
                  <span className="numeric text-caption text-subtle-foreground">
                    Used {quota.used} · Reserved {quota.reserved} · Resets{" "}
                    {formatQuotaResetUtc(quota.resetsAt)}
                  </span>
                </div>
                {demoCanResetQuota ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={
                      resetQuotaMutation.isPending || quotaResetBlocked
                    }
                    aria-describedby={
                      quotaResetBlocked ? "quota-reset-unavailable" : undefined
                    }
                    onClick={() => void handleResetQuota()}
                  >
                    {resetQuotaMutation.isPending ? (
                      <LoaderCircle
                        className="size-4 animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw
                        className="size-4"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    Reset simulated quota (demo)
                  </Button>
                ) : null}
              </div>
              <p className="mt-1.5 max-w-[78ch] text-ui-sm leading-relaxed text-subtle-foreground">
                {quota.state === "exhausted"
                  ? "Fresh generation and regeneration are blocked for this period. Existing research, notes, sources and attachments remain fully accessible. A reusable cached result can still be validated and published without consuming allowance. No real AI credits, provider balances or money are involved."
                  : "This is a deterministic demo allowance. No real AI credits, provider balances or money are consumed. Failed or cancelled attempts release their reservation; cache hits do not consume allowance."}
              </p>
              {quotaResetBlocked ? (
                <p
                  id="quota-reset-unavailable"
                  data-testid="quota-reset-unavailable"
                  role="status"
                  className="mt-1.5 max-w-[78ch] text-ui-sm leading-relaxed text-muted-foreground"
                >
                  Simulated quota reset is temporarily unavailable while{" "}
                  {quota.reserved} generation reservation
                  {quota.reserved === 1 ? " is" : "s are"} pending. Complete or
                  cancel pending generation first.
                </p>
              ) : null}
            </>
          ) : null}
        </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {hasExistingRevision ? (
          <Button
            type="button"
            size="sm"
            disabled={
              archived ||
              jobActive ||
              starting ||
              (isApiMode ? apiGenerationBlocked : quotaExhausted)
            }
            onClick={() => {
              setRegenerateError(null);
              setConfirmRegenerate(true);
            }}
          >
            {starting ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            Regenerate research
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={
              archived ||
              jobActive ||
              starting ||
              (isApiMode && apiGenerationBlocked)
            }
            onClick={() => void requestGeneration(operation)}
          >
            {starting ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <Sparkles className="size-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            {starting ? "Starting generation…" : "Generate research"}
          </Button>
        )}
        {jobActive ? (
          <span className="text-ui-sm text-muted-foreground">
            {isApiMode
              ? "A generation job is active. Duplicate requests are prevented."
              : "A simulated generation job is active. Duplicate requests are prevented."}
          </span>
        ) : null}
        {!isApiMode && quotaExhausted && !hasExistingRevision ? (
          <span className="text-ui-sm text-subtle-foreground">
            Fresh generation is blocked while exhausted; requesting generation
            will only succeed if a valid cached result is available.
          </span>
        ) : null}
      </div>

      {!isApiMode && quotaExhausted ? (
        <p
          role="status"
          className="glass-inset mt-4 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
        >
          <AlertTriangle
            className="mt-0.5 size-5 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>
            Simulated demo allowance is exhausted. Existing knowledge and
            personal research are unaffected.
            {demoCanResetQuota
              ? " Use Reset simulated quota (demo) to recover or wait for the period to reset."
              : " Wait for the allowance period to reset."}
          </span>
        </p>
      ) : null}

      {actionError ? (
        <p
          role="alert"
          className="glass-inset mt-4 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
        >
          <AlertTriangle
            className="mt-0.5 size-5 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          {actionError}
        </p>
      ) : null}

      {displayedJob ? (
        <div
          data-testid="generation-status"
          data-job-id={displayedJob.id}
          data-job-state={displayedJob.state}
          data-job-attempt={String(displayedJob.attempt)}
          data-job-cache-status={cacheStatus ?? ""}
          data-generation-mode={isApiMode ? "api" : "demo"}
          className="mt-5 border-t border-hairline pt-5"
        >
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ui-lg font-medium text-foreground">
                {displayedStateLabel}
              </span>
              <Badge tone={jobStateTone(displayedJob.state)}>
                {operationLabel(displayedJob.operation, entityRef)}
              </Badge>
              {cacheStatusText ? (
                <Badge
                  tone={cacheHit ? "solid" : "outline"}
                  data-testid="cache-status"
                  data-cache-status={cacheStatus ?? ""}
                >
                  {cacheStatusText}
                </Badge>
              ) : null}
              <span className="numeric text-caption text-subtle-foreground">
                Attempt {displayedJob.attempt}/{displayedJob.maxAttempts}
              </span>
            </div>
            <span className="numeric text-caption text-subtle-foreground">
              {displayedProgressLabel}
            </span>
          </div>

          {jobActive || isSucceeded ? (
            isApiMode ? (
              <div className="mt-4">
                {jobActive ? (
                  <div
                    role="progressbar"
                    aria-label="Generation in progress"
                    aria-valuetext={displayedProgressLabel ?? undefined}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover"
                  >
                    <div className="h-full w-1/3 animate-pulse rounded-full bg-foreground motion-reduce:animate-none" />
                  </div>
                ) : null}
                {displayedJob.state === "queued" ? (
                  <p className="mt-2 text-ui-sm text-subtle-foreground">
                    Waiting for the durable worker to claim this queued job.
                  </p>
                ) : null}
                {displayedJob.state === "retry_wait" ? (
                  <p className="mt-2 text-ui-sm text-subtle-foreground">
                    Automatic retry scheduled after a retryable provider error.
                    No action is needed; status polling continues.
                  </p>
                ) : null}
                <ol
                  aria-label="Generation lifecycle"
                  className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3"
                >
                  {apiGenerationPhaseSteps.map((step, index) => {
                    const complete =
                      displayedJob.state === "succeeded" ||
                      index < apiActiveStepIndex;
                    const current =
                      displayedJob.state !== "succeeded" &&
                      index === apiActiveStepIndex;
                    return (
                      <li
                        key={step.state}
                        aria-current={current ? "step" : undefined}
                        className={cn(
                          "flex items-start gap-2 rounded-xl px-2.5 py-2 text-ui-sm",
                          current
                            ? "glass-inset text-foreground"
                            : "text-subtle-foreground",
                        )}
                      >
                        {complete ? (
                          <Check
                            className="mt-0.5 size-4 shrink-0 text-foreground"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : current ? (
                          <LoaderCircle
                            className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle
                            className="mt-0.5 size-4 shrink-0"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          <span className="block font-medium">{step.label}</span>
                          <span className="block text-caption text-subtle-foreground">
                            {step.description}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : (
            <div className="mt-4">
              <div
                role="progressbar"
                aria-label="Simulated generation progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent ?? 0}
                aria-valuetext={generationProgressLabel(displayedJob.state)}
                className="h-1.5 w-full overflow-hidden rounded-full bg-surface-hover"
              >
                <div
                  className="h-full rounded-full bg-foreground transition-[width] duration-300 ease-[var(--ease-out-soft)] motion-reduce:transition-none"
                  style={{ width: `${progressPercent ?? 0}%` }}
                />
              </div>
              <ol
                aria-label="Generation lifecycle"
                className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
              >
                {generationPhaseSteps.map((step, index) => {
                  const skippedOnCacheHit =
                    cacheHit &&
                    (step.state === "retrieving" ||
                      step.state === "generating");
                  const complete =
                    !skippedOnCacheHit &&
                    (displayedJob.state === "succeeded" ||
                      index < activeStepIndex);
                  const current =
                    !skippedOnCacheHit && index === activeStepIndex;
                  return (
                    <li
                      key={step.state}
                      aria-current={current ? "step" : undefined}
                      className={cn(
                        "flex items-start gap-2 rounded-xl px-2.5 py-2 text-ui-sm",
                        current
                          ? "glass-inset text-foreground"
                          : "text-subtle-foreground",
                        skippedOnCacheHit && "opacity-70",
                      )}
                    >
                      {complete ? (
                        <Check
                          className="mt-0.5 size-4 shrink-0 text-foreground"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : current ? (
                        <LoaderCircle
                          className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="mt-0.5 size-4 shrink-0"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        <span className="block font-medium">{step.label}</span>
                        <span className="block text-caption text-subtle-foreground">
                          {skippedOnCacheHit
                            ? "Skipped — valid cached result reused."
                            : step.description}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
            )
          ) : null}

          {isSucceeded ? (
            <p className="mt-4 max-w-[72ch] text-ui-sm leading-relaxed text-muted-foreground">
              {isApiMode
                ? cacheHit
                  ? "A valid cached result was reused and the job completed without a new provider call. The active revision and its Stage 2 remain locked until explicit reveal; previous revisions and personal research were not modified."
                  : "Stage 1 and complete Stage 2 were published together in a new immutable revision and set active. Stage 2 is stored durably with the revision and remains locked until explicit per-user reveal; previous revisions and personal research were not modified."
                : cacheHit
                  ? "Simulated research was reused from a validated workspace cache entry and published as a new immutable revision with fresh revision-local sources. Stage 2 for this revision begins locked; reveal records and personal research were not transferred or modified."
                  : "Simulated research was published as a new immutable revision and set as the active revision. Stage 2 for this revision begins locked; previously revealed revisions keep their own reveal records. Personal research and historical revisions were not modified."}
            </p>
          ) : null}

          {isFailed ? (
            <div
              role="alert"
              className="glass-inset mt-4 rounded-2xl px-4 py-4"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-ui font-medium text-foreground">
                    {generationFailureTitle(displayedJob.safeErrorCode)}
                  </p>
                  <p className="mt-1 max-w-[72ch] text-ui-sm leading-relaxed text-muted-foreground">
                    {generationFailureMessage(displayedJob.safeErrorCode)}
                  </p>
                  {isUnsupportedState ? (
                    <p className="mt-2 max-w-[72ch] text-ui-sm leading-relaxed text-subtle-foreground">
                      Edit the title or membership to use a supported
                      demonstration topic, then start a new generation. No
                      revision was created.
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canRetry ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={
                          retrying ||
                          (quotaExhausted && !cacheHit)
                        }
                        onClick={() => void retryJob()}
                      >
                        {retrying ? (
                          <LoaderCircle
                            className="size-4 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <RefreshCw
                            className="size-4"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                        Retry generation
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {isCancelled ? (
            <div className="glass-inset mt-4 rounded-2xl px-4 py-4">
              <p className="text-ui font-medium text-foreground">
                {generationFailureTitle("cancelled")}
              </p>
              <p className="mt-1 max-w-[72ch] text-ui-sm leading-relaxed text-muted-foreground">
                {generationFailureMessage("cancelled")}
              </p>
              {isApiMode && canRetry ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={retrying}
                    onClick={() => void retryJob()}
                  >
                    {retrying ? (
                      <LoaderCircle
                        className="size-4 animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw
                        className="size-4"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    Retry generation
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {isPollingError ? (
            <div
              role="alert"
              className="glass-inset mt-4 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3"
            >
              <p className="text-ui-sm text-foreground">
                {toUserMessage(polledJob.error)}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void polledJob.refetch()}
              >
                <RefreshCw
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Retry
              </Button>
            </div>
          ) : null}

          {isApiMode && polledJob.pollingPaused && jobActive ? (
            <div
              role="status"
              className="glass-inset mt-4 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3"
            >
              <p className="text-ui-sm text-foreground">
                Automatic status polling paused after five minutes. The job may
                still be processing in the durable worker.
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void polledJob.refreshNow()}
              >
                <RefreshCw
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Refresh status
              </Button>
            </div>
          ) : null}

          {canCancel ? (
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={cancelling}
                onClick={() => void cancelJob()}
              >
                {cancelling ? (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <Square
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                Cancel generation
              </Button>
              <span className="text-ui-sm text-subtle-foreground">
                Cancelling prevents publication; no revision will be created
                or changed.
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={confirmRegenerate}
        onOpenChange={(next) => {
          if (!next && !starting) {
            setConfirmRegenerate(false);
            setRegenerateError(null);
          }
        }}
      >
        <DialogContent
          aria-describedby="regenerate-description"
          className="max-w-md"
        >
          <div className="glass-inset flex size-12 items-center justify-center rounded-full">
            <RefreshCw
              className="size-5 text-muted-foreground"
              strokeWidth={1.6}
              aria-hidden="true"
            />
          </div>
          <DialogTitle className="mt-4">Regenerate research?</DialogTitle>
          <DialogDescription id="regenerate-description">
            {isApiMode
              ? "Regeneration queues a fresh generation request with cache bypass for the durable worker. It publishes a new immutable research revision; the current revision, historical revisions, sources, reveal records and membership snapshots remain preserved. The new revision starts with its own reveal state, so Stage 2 begins locked even if an older revision was revealed. Personal research is never modified."
              : "Regeneration creates a new immutable research revision from the deterministic local demonstration fixture. The current revision and all historical revisions, their sources, reveal records and historical membership snapshots remain preserved. The new revision starts with its own reveal state, so Stage 2 begins locked even if an older revision was revealed. Personal research is never modified."}
          </DialogDescription>
          {regenerateError ? (
            <p
              role="alert"
              className="glass-inset mt-3 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
            >
              <AlertTriangle
                className="mt-0.5 size-5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {regenerateError}
            </p>
          ) : null}
          {!isApiMode && quotaExhausted ? (
            <p
              role="status"
              className="glass-inset mt-3 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-muted-foreground"
            >
              Simulated demo allowance is exhausted, so explicit regeneration
              cannot start. Reset the simulated quota (demo) or wait for the
              period to reset.
            </p>
          ) : null}
          {isApiMode && apiGenerationBlocked ? (
            <p
              role="status"
              className="glass-inset mt-3 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-muted-foreground"
            >
              {apiAvailabilitySummary(groqAvailability)}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={starting}
              onClick={() => {
                setConfirmRegenerate(false);
                setRegenerateError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                starting ||
                (isApiMode ? apiGenerationBlocked : quotaExhausted)
              }
              onClick={() => void requestGeneration("refresh")}
            >
              {starting ? (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <RefreshCw
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              Create new revision
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
