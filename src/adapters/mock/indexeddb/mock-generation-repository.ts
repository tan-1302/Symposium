import type { IDBPDatabase } from "idb";

import type {
  EntityRef,
  IdempotencyOperation,
  IdempotencyRecord,
  MutationOptions,
  UUID,
} from "@/domain/contracts";
import {
  idempotencyScopeKey,
  mutationOptionsSchema,
  parseContract,
  SymposiumError,
} from "@/domain/contracts";
import {
  createGenerationJobInputSchema,
  generationJobDtoSchema,
  generationJobFilterSchema,
  isGenerationJobActive,
  isGenerationJobAdvancing,
  isGenerationJobTerminal,
  nextGenerationJobState,
  simulatedGenerationOperations,
  type CreateGenerationJobInput,
  type GenerationCacheStatus,
  type GenerationJobDTO,
  type GenerationJobFilter,
  type GenerationJobState,
} from "@/domain/generation";
import {
  createSimulatedQuotaExhaustedError,
  createSimulatedQuotaResetBlockedError,
  DEFAULT_SIMULATED_QUOTA_ALLOWANCE,
  generationQuotaDtoSchema,
  MAX_SIMULATED_QUOTA_ALLOWANCE,
  simulatedQuotaPeriodFor,
  simulatedQuotaStateFor,
  type GenerationQuotaDTO,
} from "@/domain/quota";

import type { GenerationRepository } from "@/application/ports/generation-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  ConnectionMemberRecord,
  ConnectionRecord,
  DemoDB,
  GenerationCacheRecord,
  GenerationJobRecord,
  GenerationQuotaRecord,
  ObservationRecord,
  RevisionRecord,
  SourceLinkRecord,
  SourceRecord,
} from "@/adapters/mock/indexeddb/schema";
import { hashMutationRequest } from "@/adapters/mock/indexeddb/idempotency";
import {
  toConnectionEntity,
  toObservationEntity,
} from "@/adapters/mock/indexeddb/mappers";
import {
  buildGenerationCacheRecord,
  buildSimulatedCacheIdentity,
  buildSimulatedCacheKey,
  expectedFixtureVersion,
  generationCacheRecordKey,
  markGenerationCacheHit,
  validateGenerationCacheRecord,
} from "@/adapters/mock/indexeddb/generation-cache";
import {
  connectionFixtureKeyForTitles,
  observationFixtureKeyForTitle,
  buildFixtureFromKey,
  remapFixtureSources,
  validateSimulatedFixture,
  type SimulatedResearchFixture,
} from "@/adapters/mock/fixtures/generation-fixtures";
import { GenerationSimulator } from "@/adapters/mock/generation-simulator";

export interface MockGenerationRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly now?: () => string;
  readonly createId?: () => UUID;
  readonly phaseDelayMs?: number;
  readonly simulator?: GenerationSimulator;
  readonly quotaAllowance?: number;
}

class PublicationAbort extends Error {
  constructor(
    readonly code:
      | "stale_entity"
      | "membership_changed"
      | "entity_archived"
      | "publication_failed"
      | "invalid_content"
      | "cache_unavailable",
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "PublicationAbort";
  }
}

interface QuotaStoreLike {
  get(key: string): Promise<GenerationQuotaRecord | undefined>;
  put(value: GenerationQuotaRecord): Promise<unknown>;
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

function toJobDto(job: GenerationJobRecord): GenerationJobDTO {
  return parseContract(
    generationJobDtoSchema,
    {
      id: job.id,
      state: job.state,
      operation: job.operation,
      target: job.target,
      result: job.result,
      safeErrorCode: job.safeErrorCode,
      retryable: job.retryable,
      updatedAt: job.updatedAt,
      createdAt: job.createdAt,
      revisionId: job.revisionId,
      attempt: job.attempt,
      maxAttempts: job.maxAttempts,
      cacheStatus: job.cacheStatus ?? null,
    },
    "generation job",
  );
}

function ledgerOperationFor(
  operation: CreateGenerationJobInput["operation"],
  targetType: EntityRef["type"],
): IdempotencyOperation {
  if (operation === "refresh") return "generate:refresh";
  return targetType === "observation"
    ? "generate:observation"
    : "generate:connection";
}

export class MockGenerationRepository implements GenerationRepository {
  private readonly now: () => string;
  private readonly createId: () => UUID;
  private readonly phaseDelayMs: number;
  private readonly simulator: GenerationSimulator;

  constructor(private readonly options: MockGenerationRepositoryOptions) {
    this.now = options.now ?? (() => new Date().toISOString());
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.phaseDelayMs = options.phaseDelayMs ?? 450;
    this.simulator = options.simulator ?? new GenerationSimulator();
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  private owns(job: GenerationJobRecord | undefined): job is GenerationJobRecord {
    return Boolean(
      job &&
        job.workspaceId === this.options.workspaceId &&
        job.requestedBy === this.options.userId,
    );
  }

  private async readOwnedJob(
    db: IDBPDatabase<DemoDB>,
    jobId: UUID,
  ): Promise<GenerationJobRecord> {
    const job = await db.get("generationJobs", jobId);
    if (!this.owns(job)) {
      throw new SymposiumError("not_found", "Generation job was not found.");
    }
    return job;
  }

  private isDue(job: GenerationJobRecord, now: string): boolean {
    if (this.phaseDelayMs <= 0) return true;
    return Date.parse(now) >= Date.parse(job.updatedAt) + this.phaseDelayMs;
  }

  private currentQuotaAllowance(): number {
    const raw =
      this.simulator.quotaAllowance ??
      this.options.quotaAllowance ??
      DEFAULT_SIMULATED_QUOTA_ALLOWANCE;
    return Math.max(
      0,
      Math.min(MAX_SIMULATED_QUOTA_ALLOWANCE, Math.trunc(raw)),
    );
  }

  private freshQuotaBucket(now: string): GenerationQuotaRecord {
    const period = simulatedQuotaPeriodFor(now);
    return {
      key: `${this.options.userId}:${period.periodKey}`,
      userId: this.options.userId,
      periodKey: period.periodKey,
      allowance: this.currentQuotaAllowance(),
      used: 0,
      reserved: 0,
      workspaceUsage: {},
      createdAt: now,
      updatedAt: now,
      resetsAt: period.resetsAt,
    };
  }

  private quotaDtoFromRecord(
    record: GenerationQuotaRecord,
  ): GenerationQuotaDTO {
    const workspace = record.workspaceUsage[this.options.workspaceId] ?? {
      used: 0,
      reserved: 0,
    };
    const remaining = Math.max(
      0,
      record.allowance - record.used - record.reserved,
    );
    return parseContract(
      generationQuotaDtoSchema,
      {
        scope: "simulated-actor-period",
        simulated: true,
        period: "utc-day",
        periodKey: record.periodKey,
        allowance: record.allowance,
        used: record.used,
        reserved: record.reserved,
        remaining,
        workspaceUsed: workspace.used,
        workspaceReserved: workspace.reserved,
        canGenerate: remaining > 0,
        state: simulatedQuotaStateFor(remaining, record.allowance),
        resetsAt: record.resetsAt,
        updatedAt: record.updatedAt,
      },
      "generation quota",
    );
  }

  private assertQuotaInvariant(
    bucket: GenerationQuotaRecord,
    context: string,
  ): void {
    const validInteger = (value: number) =>
      Number.isInteger(value) && value >= 0;
    if (
      !validInteger(bucket.allowance) ||
      !validInteger(bucket.used) ||
      !validInteger(bucket.reserved) ||
      bucket.used + bucket.reserved > bucket.allowance
    ) {
      throw new SymposiumError(
        "internal",
        `Simulated quota accounting invariant violated during ${context}.`,
      );
    }
    for (const usage of Object.values(bucket.workspaceUsage)) {
      if (
        !validInteger(usage.used) ||
        !validInteger(usage.reserved)
      ) {
        throw new SymposiumError(
          "internal",
          `Simulated quota workspace accounting invariant violated during ${context}.`,
        );
      }
    }
  }

  private async reserveQuotaInTx(
    store: QuotaStoreLike,
    now: string,
  ): Promise<{ periodKey: string; units: number }> {
    const period = simulatedQuotaPeriodFor(now);
    const key = `${this.options.userId}:${period.periodKey}`;
    const existing = await store.get(key);
    const bucket =
      existing && existing.periodKey === period.periodKey
        ? existing
        : this.freshQuotaBucket(now);
    this.assertQuotaInvariant(bucket, "reservation");
    const remaining = bucket.allowance - bucket.used - bucket.reserved;
    if (remaining <= 0) {
      throw createSimulatedQuotaExhaustedError();
    }
    const workspace = bucket.workspaceUsage[this.options.workspaceId] ?? {
      used: 0,
      reserved: 0,
    };
    const updated: GenerationQuotaRecord = {
      ...bucket,
      reserved: bucket.reserved + 1,
      workspaceUsage: {
        ...bucket.workspaceUsage,
        [this.options.workspaceId]: {
          used: workspace.used,
          reserved: workspace.reserved + 1,
        },
      },
      updatedAt: now,
    };
    this.assertQuotaInvariant(updated, "reservation");
    await store.put(updated);
    return { periodKey: period.periodKey, units: 1 };
  }

  private async releaseQuotaReservationInTx(
    store: QuotaStoreLike,
    job: GenerationJobRecord,
    now: string,
  ): Promise<void> {
    if (
      job.quotaState !== "reserved" ||
      !job.quotaUnits ||
      job.quotaUnits <= 0
    ) {
      return;
    }
    const periodKey =
      job.quotaPeriodKey ?? simulatedQuotaPeriodFor(job.createdAt).periodKey;
    const key = `${job.requestedBy}:${periodKey}`;
    const bucket = await store.get(key);
    if (!bucket) {
      throw new SymposiumError(
        "internal",
        "Simulated quota accounting invariant violated during release: reservation bucket is missing.",
      );
    }
    this.assertQuotaInvariant(bucket, "release");
    const workspace = bucket.workspaceUsage[job.workspaceId] ?? {
      used: 0,
      reserved: 0,
    };
    if (
      bucket.reserved < job.quotaUnits ||
      workspace.reserved < job.quotaUnits
    ) {
      throw new SymposiumError(
        "internal",
        "Simulated quota accounting invariant violated during release: reservation units are missing.",
      );
    }
    const updated: GenerationQuotaRecord = {
      ...bucket,
      reserved: bucket.reserved - job.quotaUnits,
      workspaceUsage: {
        ...bucket.workspaceUsage,
        [job.workspaceId]: {
          used: workspace.used,
          reserved: workspace.reserved - job.quotaUnits,
        },
      },
      updatedAt: now,
    };
    this.assertQuotaInvariant(updated, "release");
    await store.put(updated);
  }

  private async settleQuotaConsumptionInTx(
    store: QuotaStoreLike,
    job: GenerationJobRecord,
    now: string,
  ): Promise<boolean> {
    if (
      job.quotaState !== "reserved" ||
      !job.quotaUnits ||
      job.quotaUnits <= 0
    ) {
      return false;
    }
    const periodKey =
      job.quotaPeriodKey ?? simulatedQuotaPeriodFor(job.createdAt).periodKey;
    const key = `${job.requestedBy}:${periodKey}`;
    const bucket = await store.get(key);
    if (!bucket) {
      throw new SymposiumError(
        "internal",
        "Simulated quota accounting invariant violated during settlement: reservation bucket is missing.",
      );
    }
    this.assertQuotaInvariant(bucket, "settlement");
    const workspace = bucket.workspaceUsage[job.workspaceId] ?? {
      used: 0,
      reserved: 0,
    };
    if (
      bucket.reserved < job.quotaUnits ||
      workspace.reserved < job.quotaUnits
    ) {
      throw new SymposiumError(
        "internal",
        "Simulated quota accounting invariant violated during settlement: reservation units are missing.",
      );
    }
    const updated: GenerationQuotaRecord = {
      ...bucket,
      reserved: bucket.reserved - job.quotaUnits,
      used: bucket.used + job.quotaUnits,
      workspaceUsage: {
        ...bucket.workspaceUsage,
        [job.workspaceId]: {
          used: workspace.used + job.quotaUnits,
          reserved: workspace.reserved - job.quotaUnits,
        },
      },
      updatedAt: now,
    };
    this.assertQuotaInvariant(updated, "settlement");
    await store.put(updated);
    return true;
  }

  async getQuota(signal?: AbortSignal): Promise<GenerationQuotaDTO> {
    abortIfNeeded(signal);
    const db = await this.open();
    const now = this.now();
    const period = simulatedQuotaPeriodFor(now);
    const existing = await db.get(
      "generationQuota",
      `${this.options.userId}:${period.periodKey}`,
    );
    if (existing && existing.periodKey === period.periodKey) {
      return this.quotaDtoFromRecord(existing);
    }
    return this.quotaDtoFromRecord(this.freshQuotaBucket(now));
  }

  /** Demo-only recovery control; never exposed as a production client API. */
  async resetQuota(): Promise<GenerationQuotaDTO> {
    const db = await this.open();
    const tx = db.transaction(
      ["generationJobs", "generationQuota"],
      "readwrite",
    );
    try {
      const now = this.now();
      const period = simulatedQuotaPeriodFor(now);
      const bucketKey = `${this.options.userId}:${period.periodKey}`;
      const quotaStore = tx.objectStore("generationQuota");
      const existing = await quotaStore.get(bucketKey);
      const jobs = await tx.objectStore("generationJobs").getAll();
      const outstandingUnits = jobs
        .filter(
          (job) =>
            job.requestedBy === this.options.userId &&
            job.quotaState === "reserved" &&
            (job.quotaUnits ?? 0) > 0 &&
            (job.quotaPeriodKey ??
              simulatedQuotaPeriodFor(job.createdAt).periodKey) ===
              period.periodKey,
        )
        .reduce((sum, job) => sum + (job.quotaUnits ?? 0), 0);
      const bucketReserved =
        existing && existing.periodKey === period.periodKey
          ? existing.reserved
          : 0;
      if (
        outstandingUnits > 0 ||
        bucketReserved > 0 ||
        (existing &&
          existing.periodKey === period.periodKey &&
          (existing.reserved < 0 || existing.used < 0))
      ) {
        throw createSimulatedQuotaResetBlockedError();
      }
      const bucket = this.freshQuotaBucket(now);
      this.assertQuotaInvariant(bucket, "reset");
      await quotaStore.put(bucket);
      await tx.done;
      return this.quotaDtoFromRecord(bucket);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  /** Demo-only cache maintenance; clears only this workspace/actor scope. */
  async clearCache(): Promise<number> {
    const db = await this.open();
    const tx = db.transaction("generationCache", "readwrite");
    try {
      const store = tx.objectStore("generationCache");
      const records = await store
        .index("by-scope")
        .getAll([this.options.workspaceId, this.options.userId]);
      for (const record of records) {
        await store.delete(record.key);
      }
      await tx.done;
      return records.length;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async createJob(
    input: CreateGenerationJobInput,
    options: MutationOptions,
  ): Promise<GenerationJobDTO> {
    abortIfNeeded(options.signal);
    const parsed = parseContract(
      createGenerationJobInputSchema,
      input,
      "generation request",
    );
    const parsedOptions = parseContract(
      mutationOptionsSchema,
      { idempotencyKey: options.idempotencyKey },
      "idempotency options",
    );

    if (
      !(simulatedGenerationOperations as readonly string[]).includes(
        parsed.operation,
      )
    ) {
      throw new SymposiumError(
        "unsupported",
        "Simulated generation supports formal Observations, Connections and research regeneration. This operation is reserved for a future provider.",
      );
    }
    if (parsed.operation === "observation" && parsed.target.type !== "observation") {
      throw new SymposiumError(
        "validation",
        "The generation operation does not match the target entity.",
      );
    }
    if (parsed.operation === "connection" && parsed.target.type !== "connection") {
      throw new SymposiumError(
        "validation",
        "The generation operation does not match the target entity.",
      );
    }
    if (!parsedOptions.idempotencyKey || parsedOptions.idempotencyKey.length < 8) {
      throw new SymposiumError(
        "validation",
        "A valid idempotency key is required for generation requests.",
      );
    }

    const requestHash = await hashMutationRequest({
      operation: parsed.operation,
      target: parsed.target,
      expectedEntityVersion: parsed.expectedEntityVersion ?? null,
    });
    const ledgerOperation = ledgerOperationFor(parsed.operation, parsed.target.type);
    const scopeKey = idempotencyScopeKey(
      this.options.workspaceId,
      this.options.userId,
      ledgerOperation,
      parsedOptions.idempotencyKey,
    );

    const db = await this.open();
    const tx = db.transaction(
      [
        "generationJobs",
        "idempotency",
        "observations",
        "connections",
        "connectionMembers",
        "revisions",
        "generationQuota",
        "generationCache",
      ],
      "readwrite",
    );

    try {
      const jobsStore = tx.objectStore("generationJobs");
      const idempotencyStore = tx.objectStore("idempotency");
      const existingIdempotency = await idempotencyStore.get(scopeKey);
      if (existingIdempotency) {
        if (existingIdempotency.requestHash !== requestHash) {
          throw new SymposiumError(
            "conflict",
            "The idempotency key was already used for a different request.",
          );
        }
        const original = await jobsStore.get(existingIdempotency.resultId);
        if (!this.owns(original)) {
          throw new SymposiumError(
            "internal",
            "The idempotency result could not be loaded.",
          );
        }
        await tx.done;
        return toJobDto(original);
      }

      const now = this.now();
      let targetVersion: number;
      let fixtureKey: string | null;
      let memberSnapshot: GenerationJobRecord["memberSnapshot"] = null;
      let observationCacheTitle: string | undefined;
      let connectionCacheMembers:
        | Array<{ id: UUID; title: string; version: number }>
        | undefined;

      if (parsed.target.type === "observation") {
        const observation = await tx
          .objectStore("observations")
          .get(parsed.target.id);
        if (
          !observation ||
          observation.workspaceId !== this.options.workspaceId
        ) {
          throw new SymposiumError("not_found", "Entity was not found.");
        }
        if (observation.kind !== "observation") {
          throw new SymposiumError(
            "unsupported",
            "Simulated generation is available for formal Observations and Connections. Self entities remain fully usable without generated research.",
          );
        }
        if (observation.status === "archived") {
          throw new SymposiumError(
            "validation",
            "Archived knowledge cannot generate research.",
          );
        }
        if (
          parsed.expectedEntityVersion !== undefined &&
          parsed.expectedEntityVersion !== observation.version
        ) {
          throw new SymposiumError(
            "conflict",
            "The entity changed before generation started. Reload and try again.",
          );
        }
        targetVersion = observation.version;
        fixtureKey = observationFixtureKeyForTitle(observation.title);
        observationCacheTitle = observation.title;
      } else {
        const connection = await tx
          .objectStore("connections")
          .get(parsed.target.id);
        if (
          !connection ||
          connection.workspaceId !== this.options.workspaceId
        ) {
          throw new SymposiumError("not_found", "Entity was not found.");
        }
        if (connection.kind !== "connection") {
          throw new SymposiumError(
            "unsupported",
            "Simulated generation is available for formal Observations and Connections. Self entities remain fully usable without generated research.",
          );
        }
        if (connection.status === "archived") {
          throw new SymposiumError(
            "validation",
            "Archived knowledge cannot generate research.",
          );
        }
        if (
          parsed.expectedEntityVersion !== undefined &&
          parsed.expectedEntityVersion !== connection.version
        ) {
          throw new SymposiumError(
            "conflict",
            "The entity changed before generation started. Reload and try again.",
          );
        }
        targetVersion = connection.version;

        const memberRows = await tx
          .objectStore("connectionMembers")
          .index("by-connection")
          .getAll([this.options.workspaceId, connection.id]);
        const ordered = [...memberRows].sort(
          (a, b) =>
            a.ordinal - b.ordinal ||
            a.observationId.localeCompare(b.observationId),
        );
        const memberIds = ordered.map((row) => row.observationId);
        if (memberIds.length < 2) {
          throw new SymposiumError(
            "validation",
            "A Connection requires at least two canonical members.",
          );
        }
        const inputVersions: Record<string, number> = {};
        const titles: string[] = [];
        for (const memberId of memberIds) {
          const member = await tx.objectStore("observations").get(memberId);
          if (
            !member ||
            member.workspaceId !== this.options.workspaceId ||
            member.status === "archived"
          ) {
            throw new SymposiumError(
              "validation",
              "A relationship member was not found in this workspace.",
            );
          }
          inputVersions[memberId] = member.version;
          titles.push(member.title);
        }
        memberSnapshot = { memberIds, inputVersions };
        connectionCacheMembers = memberIds.map((memberId, index) => ({
          id: memberId,
          title: titles[index] ?? "",
          version: inputVersions[memberId] ?? 0,
        }));
        fixtureKey = connectionFixtureKeyForTitles(titles);
      }

      if (parsed.operation === "refresh") {
        const revisions = await tx
          .objectStore("revisions")
          .index("by-entity")
          .getAll([
            this.options.workspaceId,
            parsed.target.type,
            parsed.target.id,
          ]);
        if (revisions.length === 0) {
          throw new SymposiumError(
            "validation",
            "Regeneration requires an existing research revision.",
          );
        }
      }

      // One logical generation per target/actor at a time: repeated clicks
      // with fresh idempotency keys return the active job rather than starting
      // another one.
      const targetJobs = await jobsStore
        .index("by-actor-target")
        .getAll([
          this.options.workspaceId,
          this.options.userId,
          parsed.target.type,
          parsed.target.id,
        ]);
      const active = targetJobs.find((job) =>
        isGenerationJobActive(job.state),
      );
      if (active) {
        const idempotencyRecord: IdempotencyRecord = {
          scopeKey,
          workspaceId: this.options.workspaceId,
          userId: this.options.userId,
          operation: ledgerOperation,
          key: parsedOptions.idempotencyKey,
          requestHash,
          resultId: active.id,
          createdAt: now,
        };
        await idempotencyStore.put(idempotencyRecord);
        await tx.done;
        return toJobDto(active);
      }

      // Cache lookup precedes quota reservation. A valid workspace/actor cache
      // hit reuses validated simulated research without consuming quota or
      // repeating retrieval/generation phases. Explicit regeneration bypasses
      // cache reads and always performs fresh generation.
      let cacheKey: string | null = null;
      let cacheIdentity: string | null = null;
      if (fixtureKey) {
        const fixtureVersion = expectedFixtureVersion(fixtureKey);
        const cacheIdentityInput =
          parsed.target.type === "observation"
            ? {
                workspaceId: this.options.workspaceId,
                userId: this.options.userId,
                entityType: "observation" as const,
                fixtureKey,
                fixtureVersion,
                observationTitle: observationCacheTitle,
              }
            : {
                workspaceId: this.options.workspaceId,
                userId: this.options.userId,
                entityType: "connection" as const,
                fixtureKey,
                fixtureVersion,
                members: connectionCacheMembers,
              };
        cacheKey = buildSimulatedCacheKey(cacheIdentityInput);
        cacheIdentity = buildSimulatedCacheIdentity(cacheIdentityInput);
      }
      let cacheStatus: GenerationCacheStatus = "miss";
      if (parsed.operation === "refresh") {
        cacheStatus = "bypass";
      } else if (cacheKey && fixtureKey) {
        const cacheStore = tx.objectStore("generationCache");
        const cacheRecord = await cacheStore.get(
          generationCacheRecordKey(
            this.options.workspaceId,
            this.options.userId,
            cacheKey,
          ),
        );
        if (cacheRecord) {
          const validation = validateGenerationCacheRecord(cacheRecord, {
            workspaceId: this.options.workspaceId,
            userId: this.options.userId,
            entityType: parsed.target.type,
            fixtureKey,
            canonicalIdentity: cacheIdentity ?? "",
          });
          cacheStatus = validation.status;
        } else {
          const priorDifferentKey = targetJobs.find(
            (job) => job.cacheKey && job.cacheKey !== cacheKey,
          );
          cacheStatus = priorDifferentKey ? "invalidated" : "miss";
        }
      }

      let quotaUnits = 0;
      let quotaState: GenerationJobRecord["quotaState"] = "none";
      let quotaPeriodKey: string | null = null;
      if (cacheStatus !== "hit") {
        const reservation = await this.reserveQuotaInTx(
          tx.objectStore("generationQuota"),
          now,
        );
        quotaUnits = reservation.units;
        quotaState = "reserved";
        quotaPeriodKey = reservation.periodKey;
      }

      const job: GenerationJobRecord = {
        id: this.createId(),
        workspaceId: this.options.workspaceId,
        requestedBy: this.options.userId,
        operation: parsed.operation,
        target: parsed.target,
        targetVersion,
        memberSnapshot,
        fixtureKey,
        state: "queued",
        attempt: 1,
        maxAttempts: 3,
        safeErrorCode: null,
        retryable: false,
        result: null,
        revisionId: null,
        cacheStatus,
        cacheKey,
        cacheIdentity,
        quotaUnits,
        quotaState,
        quotaPeriodKey,
        createdAt: now,
        updatedAt: now,
        startedAt: null,
        completedAt: null,
      };
      await jobsStore.put(job);
      const idempotencyRecord: IdempotencyRecord = {
        scopeKey,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        operation: ledgerOperation,
        key: parsedOptions.idempotencyKey,
        requestHash,
        resultId: job.id,
        createdAt: now,
      };
      await idempotencyStore.put(idempotencyRecord);
      await tx.done;
      return toJobDto(job);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async getJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO> {
    abortIfNeeded(signal);
    const db = await this.open();
    const job = await this.readOwnedJob(db, jobId);
    const now = this.now();
    if (
      isGenerationJobAdvancing(job.state) &&
      this.isDue(job, now) &&
      !(job.state === "publishing" && this.simulator.isHeldBeforePublish)
    ) {
      return this.advanceOnce(jobId, false);
    }
    return toJobDto(job);
  }

  async listJobs(
    filter: GenerationJobFilter = {},
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO[]> {
    abortIfNeeded(signal);
    const parsed = parseContract(
      generationJobFilterSchema,
      filter,
      "generation job filter",
    );
    const db = await this.open();
    const jobs = await db.getAllFromIndex("generationJobs", "by-workspace-actor", [
      this.options.workspaceId,
      this.options.userId,
    ]);
    return jobs
      .filter(
        (job) =>
          !parsed.target ||
          (job.target.type === parsed.target.type &&
            job.target.id === parsed.target.id),
      )
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) ||
          a.id.localeCompare(b.id),
      )
      .map(toJobDto);
  }

  async cancelJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO> {
    abortIfNeeded(signal);
    const db = await this.open();
    const tx = db.transaction(
      ["generationJobs", "generationQuota"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("generationJobs");
      const job = await store.get(jobId);
      if (!this.owns(job)) {
        throw new SymposiumError("not_found", "Generation job was not found.");
      }
      if (job.state === "cancelled") {
        await tx.done;
        return toJobDto(job);
      }
      if (isGenerationJobTerminal(job.state)) {
        throw new SymposiumError(
          "conflict",
          "Generation job is already complete and cannot be cancelled.",
        );
      }
      const now = this.now();
      await this.releaseQuotaReservationInTx(
        tx.objectStore("generationQuota"),
        job,
        now,
      );
      const updated: GenerationJobRecord = {
        ...job,
        state: "cancelled",
        safeErrorCode: "cancelled",
        retryable: false,
        quotaState:
          job.quotaState === "reserved" ? "released" : job.quotaState,
        updatedAt: now,
        completedAt: now,
      };
      await store.put(updated);
      await tx.done;
      return toJobDto(updated);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  async retryJob(jobId: UUID, signal?: AbortSignal): Promise<GenerationJobDTO> {
    abortIfNeeded(signal);
    const db = await this.open();
    const tx = db.transaction(
      ["generationJobs", "generationQuota"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("generationJobs");
      const quotaStore = tx.objectStore("generationQuota");
      const job = await store.get(jobId);
      if (!this.owns(job)) {
        throw new SymposiumError("not_found", "Generation job was not found.");
      }
      const retryableFailure =
        job.state === "retry_wait" || (job.state === "failed" && job.retryable);
      if (!retryableFailure) {
        if (job.state === "failed") {
          throw new SymposiumError(
            "conflict",
            "This generation job cannot be retried. Regenerate research from the current state.",
          );
        }
        throw new SymposiumError(
          "conflict",
          "Generation job cannot be retried in its current state.",
        );
      }
      const now = this.now();
      if (job.attempt >= job.maxAttempts) {
        await this.releaseQuotaReservationInTx(quotaStore, job, now);
        const exhausted: GenerationJobRecord = {
          ...job,
          state: "failed",
          safeErrorCode: "retry_exhausted",
          retryable: false,
          quotaState:
            job.quotaState === "reserved" ? "released" : job.quotaState,
          updatedAt: now,
          completedAt: now,
        };
        await store.put(exhausted);
        await tx.done;
        return toJobDto(exhausted);
      }
      // A failed attempt releases its reservation; retry re-checks and
      // re-reserves quota atomically unless this is a free cache-hit job.
      if (job.quotaState === "reserved") {
        await this.releaseQuotaReservationInTx(quotaStore, job, now);
      }
      let quotaUnits = job.quotaUnits ?? 0;
      let quotaState: GenerationJobRecord["quotaState"] =
        job.quotaState === "reserved" ? "released" : job.quotaState;
      let quotaPeriodKey = job.quotaPeriodKey ?? null;
      if (job.cacheStatus !== "hit") {
        const reservation = await this.reserveQuotaInTx(quotaStore, now);
        quotaUnits = reservation.units;
        quotaState = "reserved";
        quotaPeriodKey = reservation.periodKey;
      }
      const updated: GenerationJobRecord = {
        ...job,
        state: "queued",
        attempt: job.attempt + 1,
        safeErrorCode: null,
        retryable: false,
        quotaUnits,
        quotaState,
        quotaPeriodKey,
        updatedAt: now,
        completedAt: null,
      };
      await store.put(updated);
      await tx.done;
      return toJobDto(updated);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  /**
   * Deterministic stepping helper used by tests; production UI polls `getJob`
   * which advances only when the persisted phase delay has elapsed.
   */
  async advanceJob(jobId: UUID): Promise<GenerationJobDTO> {
    return this.advanceOnce(jobId, true);
  }

  private async transitionSimple(
    jobId: UUID,
    expectedState: GenerationJobState,
    nextState: GenerationJobState,
    now: string,
  ): Promise<GenerationJobDTO> {
    const db = await this.open();
    const tx = db.transaction("generationJobs", "readwrite");
    try {
      const store = tx.objectStore("generationJobs");
      const job = await store.get(jobId);
      if (!this.owns(job)) {
        throw new SymposiumError("not_found", "Generation job was not found.");
      }
      if (job.state !== expectedState) {
        await tx.done;
        return toJobDto(job);
      }
      const updated: GenerationJobRecord = {
        ...job,
        state: nextState,
        updatedAt: now,
        startedAt: job.startedAt ?? now,
      };
      await store.put(updated);
      await tx.done;
      return toJobDto(updated);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  private async failJob(
    jobId: UUID,
    terminalState: "failed" | "retry_wait",
    code: string,
    retryable: boolean,
    now: string,
  ): Promise<GenerationJobDTO> {
    const db = await this.open();
    const tx = db.transaction(
      ["generationJobs", "generationQuota"],
      "readwrite",
    );
    try {
      const store = tx.objectStore("generationJobs");
      const job = await store.get(jobId);
      if (!this.owns(job)) {
        throw new SymposiumError("not_found", "Generation job was not found.");
      }
      if (isGenerationJobTerminal(job.state)) {
        await tx.done;
        return toJobDto(job);
      }
      await this.releaseQuotaReservationInTx(
        tx.objectStore("generationQuota"),
        job,
        now,
      );
      const updated: GenerationJobRecord = {
        ...job,
        state: terminalState,
        safeErrorCode: code,
        retryable,
        quotaState:
          job.quotaState === "reserved" ? "released" : job.quotaState,
        updatedAt: now,
        completedAt: terminalState === "failed" ? now : null,
      };
      await store.put(updated);
      await tx.done;
      return toJobDto(updated);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      throw error;
    }
  }

  private loadValidatedFixture(
    fixtureKey: string | null,
  ): SimulatedResearchFixture {
    if (!fixtureKey) {
      throw new SymposiumError(
        "validation",
        "No simulated fixture is available for this entity's topic or relationship.",
      );
    }
    const fixture = buildFixtureFromKey(fixtureKey);
    if (!fixture) {
      throw new SymposiumError(
        "validation",
        "No simulated fixture is available for this entity's topic or relationship.",
      );
    }
    if (this.simulator.consumeCorruptFixture()) {
      const broken = JSON.parse(
        JSON.stringify(fixture),
      ) as SimulatedResearchFixture;
      (
        broken.stage2 as unknown as { schemaVersion: number }
      ).schemaVersion = 99;
      validateSimulatedFixture(broken);
      return broken;
    }
    validateSimulatedFixture(fixture);
    return fixture;
  }

  private async publishJob(
    jobId: UUID,
    job: GenerationJobRecord,
    fixture: SimulatedResearchFixture | null,
    now: string,
  ): Promise<GenerationJobDTO> {
    const db = await this.open();
    const tx = db.transaction(
      [
        "generationJobs",
        "observations",
        "connections",
        "connectionMembers",
        "revisions",
        "sources",
        "sourceLinks",
        "generationQuota",
        "generationCache",
      ],
      "readwrite",
    );

    try {
      const jobsStore = tx.objectStore("generationJobs");
      const observationsStore = tx.objectStore("observations");
      const connectionsStore = tx.objectStore("connections");
      const membersStore = tx.objectStore("connectionMembers");
      const revisionsStore = tx.objectStore("revisions");
      const sourcesStore = tx.objectStore("sources");
      const linksStore = tx.objectStore("sourceLinks");
      const quotaStore = tx.objectStore("generationQuota");
      const cacheStore = tx.objectStore("generationCache");

      const current = await jobsStore.get(jobId);
      if (!this.owns(current)) {
        throw new SymposiumError("not_found", "Generation job was not found.");
      }
      if (current.state !== "publishing") {
        await tx.done;
        return toJobDto(current);
      }

      const cacheStatus: GenerationCacheStatus = current.cacheStatus ?? "miss";
      let templateFixture: SimulatedResearchFixture | null = fixture;
      let cacheRecord: GenerationCacheRecord | undefined;
      if (cacheStatus === "hit") {
        if (!current.cacheKey) {
          throw new PublicationAbort("cache_unavailable", false);
        }
        const cacheKeyId = generationCacheRecordKey(
          this.options.workspaceId,
          this.options.userId,
          current.cacheKey,
        );
        cacheRecord = await cacheStore.get(cacheKeyId);
        const validation = validateGenerationCacheRecord(cacheRecord, {
          workspaceId: this.options.workspaceId,
          userId: this.options.userId,
          entityType: job.target.type,
          fixtureKey: job.fixtureKey ?? "",
          canonicalIdentity: current.cacheIdentity ?? "",
        });
        if (validation.status !== "hit") {
          throw new PublicationAbort("cache_unavailable", false);
        }
        templateFixture = validation.fixture;
      }
      if (!templateFixture) {
        throw new PublicationAbort("cache_unavailable", false);
      }

      const sourceIdMap = new Map<string, UUID>(
        templateFixture.sources.map((source) => [source.id, this.createId()]),
      );
      let stage1: SimulatedResearchFixture["stage1"];
      let stage2: SimulatedResearchFixture["stage2"];
      try {
        const remapped = remapFixtureSources(templateFixture, sourceIdMap);
        stage1 = remapped.stage1;
        stage2 = remapped.stage2;
        validateSimulatedFixture({
          ...templateFixture,
          stage1,
          stage2,
          sources: templateFixture.sources.map((source) => ({
            ...source,
            id: sourceIdMap.get(source.id)!,
          })),
        });
      } catch {
        throw new PublicationAbort("invalid_content", true);
      }

      let entity: ObservationRecord | ConnectionRecord | undefined;
      if (job.target.type === "observation") {
        entity = await observationsStore.get(job.target.id);
      } else {
        entity = await connectionsStore.get(job.target.id);
      }
      if (!entity || entity.workspaceId !== this.options.workspaceId) {
        throw new PublicationAbort("stale_entity", false);
      }
      if (entity.status === "archived") {
        throw new PublicationAbort("entity_archived", false);
      }

      if (job.target.type === "connection") {
        const memberRows: ConnectionMemberRecord[] = await membersStore
          .index("by-connection")
          .getAll([this.options.workspaceId, job.target.id]);
        const ordered = [...memberRows].sort(
          (a, b) =>
            a.ordinal - b.ordinal ||
            a.observationId.localeCompare(b.observationId),
        );
        const currentMemberIds = ordered.map((row) => row.observationId);
        const snapshotMemberIds = job.memberSnapshot?.memberIds ?? [];
        if (currentMemberIds.join("|") !== snapshotMemberIds.join("|")) {
          throw new PublicationAbort("membership_changed", false);
        }
        for (const memberId of currentMemberIds) {
          const member = await observationsStore.get(memberId);
          if (
            !member ||
            member.workspaceId !== this.options.workspaceId ||
            member.status === "archived" ||
            job.memberSnapshot?.inputVersions?.[memberId] !== member.version
          ) {
            throw new PublicationAbort("membership_changed", false);
          }
        }
      }

      if (entity.version !== job.targetVersion) {
        throw new PublicationAbort("stale_entity", false);
      }

      const existingRevisions: RevisionRecord[] = await revisionsStore
        .index("by-entity")
        .getAll([
          this.options.workspaceId,
          job.target.type,
          job.target.id,
        ]);
      const revisionNo =
        existingRevisions.reduce(
          (max, revision) => Math.max(max, revision.revisionNo),
          0,
        ) + 1;
      const revisionId = this.createId();

      const revision: RevisionRecord = {
        id: revisionId,
        workspaceId: this.options.workspaceId,
        entityType: job.target.type,
        entityId: job.target.id,
        revisionNo,
        stage1,
        stage2,
        memberSnapshot: job.memberSnapshot
          ? {
              memberIds: [...job.memberSnapshot.memberIds],
              inputVersions: { ...job.memberSnapshot.inputVersions },
            }
          : null,
        schemaVersion: 1,
        provenance: {
          ...templateFixture.provenance,
          fixtureKey: templateFixture.fixtureKey,
          simulated: "true",
          ...(current.cacheStatus ? { cacheStatus: current.cacheStatus } : {}),
        },
        createdBy: this.options.userId,
        createdAt: now,
      };
      await revisionsStore.put(revision);

      for (const source of templateFixture.sources) {
        const mappedId = sourceIdMap.get(source.id);
        if (!mappedId) {
          throw new SymposiumError(
            "internal",
            "Generated source mapping was incomplete.",
          );
        }
        const sourceRecord: SourceRecord = {
          id: mappedId,
          workspaceId: this.options.workspaceId,
          createdBy: this.options.userId,
          title: source.title,
          url: source.url,
          authors: [...source.authors],
          publisher: source.publisher,
          publishedAt: source.publishedAt,
          retrievedAt: source.retrievedAt,
          sourceType: source.sourceType,
          snippet: source.snippet,
        };
        await sourcesStore.put(sourceRecord);
        const link: SourceLinkRecord = {
          key: `generated:${mappedId}:${job.target.type}:${job.target.id}:${revisionId}`,
          workspaceId: this.options.workspaceId,
          sourceId: mappedId,
          entityType: job.target.type,
          entityId: job.target.id,
          revisionId,
          citationKey: source.citationKey,
          visibility: source.visibility,
        };
        await linksStore.put(link);
      }

      if (current.cacheKey && current.cacheIdentity) {
        const cacheKeyId = generationCacheRecordKey(
          this.options.workspaceId,
          this.options.userId,
          current.cacheKey,
        );
        if (cacheStatus === "hit") {
          if (!cacheRecord) {
            throw new PublicationAbort("cache_unavailable", false);
          }
          await cacheStore.put(markGenerationCacheHit(cacheRecord, now));
        } else {
          const existing = await cacheStore.get(cacheKeyId);
          const nextCacheRecord = buildGenerationCacheRecord({
            workspaceId: this.options.workspaceId,
            userId: this.options.userId,
            cacheKey: current.cacheKey,
            canonicalIdentity: current.cacheIdentity,
            fixture: templateFixture,
            now,
            existing:
              existing && existing.fixtureKey === templateFixture.fixtureKey
                ? existing
                : undefined,
          });
          await cacheStore.put(nextCacheRecord);
        }
      }

      let nextQuotaState: GenerationJobRecord["quotaState"] =
        current.quotaState ?? "none";
      if (nextQuotaState === "reserved") {
        await this.settleQuotaConsumptionInTx(quotaStore, current, now);
        nextQuotaState = "consumed";
      }

      // Inject failure after staging writes (revision, sources, links, cache,
      // quota settlement) so the transaction rollback path is exercised end to
      // end: no partial artifact or accounting state may survive.
      if (this.simulator.consumeFault("publication")) {
        throw new PublicationAbort("publication_failed", true);
      }

      const updatedEntity = {
        ...entity,
        activeRevisionId: revisionId,
        status: "ready" as const,
        version: entity.version + 1,
        updatedAt: now,
      };
      if (job.target.type === "observation") {
        toObservationEntity(updatedEntity as ObservationRecord);
        await observationsStore.put(updatedEntity as ObservationRecord);
      } else {
        toConnectionEntity(updatedEntity as ConnectionRecord);
        await connectionsStore.put(updatedEntity as ConnectionRecord);
      }

      const updatedJob: GenerationJobRecord = {
        ...current,
        state: "succeeded",
        result: job.target,
        revisionId,
        safeErrorCode: null,
        retryable: false,
        quotaState: nextQuotaState,
        startedAt: current.startedAt ?? now,
        completedAt: now,
        updatedAt: now,
      };
      await jobsStore.put(updatedJob);
      await tx.done;
      return toJobDto(updatedJob);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already completed or aborted.
      }
      try {
        await tx.done;
      } catch {
        // Expected AbortError.
      }
      if (error instanceof PublicationAbort) {
        return this.failJob(
          jobId,
          "failed",
          error.code,
          error.retryable,
          now,
        );
      }
      throw error;
    }
  }

  private async advanceOnce(
    jobId: UUID,
    force: boolean,
  ): Promise<GenerationJobDTO> {
    const db = await this.open();
    const job = await this.readOwnedJob(db, jobId);
    if (!isGenerationJobAdvancing(job.state)) {
      return toJobDto(job);
    }
    const now = this.now();
    if (!force && !this.isDue(job, now)) {
      return toJobDto(job);
    }
    if (job.state === "publishing" && this.simulator.isHeldBeforePublish) {
      return toJobDto(job);
    }

    switch (job.state) {
      case "queued": {
        if (job.cacheStatus === "hit") {
          // Cache hits skip retrieval/generation simulation and proceed
          // directly to validation/publication.
          return this.transitionSimple(jobId, "queued", "validating", now);
        }
        return this.transitionSimple(jobId, "queued", "retrieving", now);
      }
      case "retrieving": {
        const next = nextGenerationJobState(job.state);
        if (!next) return toJobDto(job);
        return this.transitionSimple(jobId, job.state, next, now);
      }
      case "generating": {
        if (this.simulator.consumeFault("transient")) {
          return this.failJob(
            jobId,
            "retry_wait",
            "simulated_transient",
            true,
            now,
          );
        }
        if (!job.fixtureKey) {
          return this.failJob(
            jobId,
            "failed",
            "fixture_unavailable",
            false,
            now,
          );
        }
        return this.transitionSimple(jobId, "generating", "validating", now);
      }
      case "validating": {
        if (this.simulator.consumeFault("validation")) {
          return this.failJob(jobId, "failed", "invalid_content", true, now);
        }
        if (job.cacheStatus === "hit") {
          if (!job.cacheKey || !job.fixtureKey) {
            return this.failJob(jobId, "failed", "cache_unavailable", false, now);
          }
          const cacheRecord = await db.get(
            "generationCache",
            generationCacheRecordKey(
              this.options.workspaceId,
              this.options.userId,
              job.cacheKey,
            ),
          );
          const validation = validateGenerationCacheRecord(cacheRecord, {
            workspaceId: this.options.workspaceId,
            userId: this.options.userId,
            entityType: job.target.type,
            fixtureKey: job.fixtureKey,
            canonicalIdentity: job.cacheIdentity ?? "",
          });
          if (validation.status !== "hit") {
            return this.failJob(jobId, "failed", "cache_unavailable", false, now);
          }
          return this.transitionSimple(jobId, "validating", "publishing", now);
        }
        try {
          this.loadValidatedFixture(job.fixtureKey);
        } catch (error) {
          const code =
            error instanceof SymposiumError &&
            error.message.startsWith("No simulated fixture")
              ? "fixture_unavailable"
              : "invalid_content";
          return this.failJob(
            jobId,
            "failed",
            code,
            code === "invalid_content",
            now,
          );
        }
        return this.transitionSimple(jobId, "validating", "publishing", now);
      }
      case "publishing": {
        if (job.cacheStatus === "hit") {
          return this.publishJob(jobId, job, null, now);
        }
        let fixture: SimulatedResearchFixture;
        try {
          fixture = this.loadValidatedFixture(job.fixtureKey);
        } catch (error) {
          const code =
            error instanceof SymposiumError &&
            error.message.startsWith("No simulated fixture")
              ? "fixture_unavailable"
              : "invalid_content";
          return this.failJob(
            jobId,
            "failed",
            code,
            code === "invalid_content",
            now,
          );
        }
        return this.publishJob(jobId, job, fixture, now);
      }
      default:
        return toJobDto(job);
    }
  }
}
