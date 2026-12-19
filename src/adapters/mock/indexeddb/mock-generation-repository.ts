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
  type GenerationJobDTO,
  type GenerationJobFilter,
  type GenerationJobState,
} from "@/domain/generation";

import type { GenerationRepository } from "@/application/ports/generation-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import type {
  ConnectionMemberRecord,
  ConnectionRecord,
  DemoDB,
  GenerationJobRecord,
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
}

class PublicationAbort extends Error {
  constructor(
    readonly code:
      | "stale_entity"
      | "membership_changed"
      | "entity_archived"
      | "publication_failed",
    readonly retryable: boolean,
  ) {
    super(code);
    this.name = "PublicationAbort";
  }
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
    return this.options.database.open();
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
    const tx = db.transaction("generationJobs", "readwrite");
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
      const updated: GenerationJobRecord = {
        ...job,
        state: "cancelled",
        safeErrorCode: "cancelled",
        retryable: false,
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
    const tx = db.transaction("generationJobs", "readwrite");
    try {
      const store = tx.objectStore("generationJobs");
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
        const exhausted: GenerationJobRecord = {
          ...job,
          state: "failed",
          safeErrorCode: "retry_exhausted",
          retryable: false,
          updatedAt: now,
          completedAt: now,
        };
        await store.put(exhausted);
        await tx.done;
        return toJobDto(exhausted);
      }
      const updated: GenerationJobRecord = {
        ...job,
        state: "queued",
        attempt: job.attempt + 1,
        safeErrorCode: null,
        retryable: false,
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
    const tx = db.transaction("generationJobs", "readwrite");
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
      const updated: GenerationJobRecord = {
        ...job,
        state: terminalState,
        safeErrorCode: code,
        retryable,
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
    fixture: SimulatedResearchFixture,
    now: string,
  ): Promise<GenerationJobDTO> {
    const sourceIdMap = new Map<string, UUID>(
      fixture.sources.map((source) => [source.id, this.createId()]),
    );
    const { stage1, stage2 } = remapFixtureSources(fixture, sourceIdMap);
    const remappedFixture: SimulatedResearchFixture = {
      ...fixture,
      stage1,
      stage2,
      sources: fixture.sources.map((source) => ({
        ...source,
        id: sourceIdMap.get(source.id)!,
      })),
    };
    validateSimulatedFixture(remappedFixture);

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

      const current = await jobsStore.get(jobId);
      if (!this.owns(current)) {
        throw new SymposiumError("not_found", "Generation job was not found.");
      }
      if (current.state !== "publishing") {
        await tx.done;
        return toJobDto(current);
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
          ...fixture.provenance,
          fixtureKey: fixture.fixtureKey,
          simulated: "true",
        },
        createdBy: this.options.userId,
        createdAt: now,
      };
      await revisionsStore.put(revision);

      for (const source of fixture.sources) {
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

      // Inject failure after staging writes so the transaction rollback path is
      // exercised end to end: no revision, source, link, entity pointer or job
      // success state may survive.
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
      case "queued":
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
