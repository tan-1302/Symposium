import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import { isSimulatedQuotaExhaustedError } from "@/domain/quota";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { GenerationSimulator } from "@/adapters/mock/generation-simulator";
import {
  validateGenerationCacheRecord,
  type CacheValidationResult,
} from "@/adapters/mock/indexeddb/generation-cache";
import {
  SIMULATED_GENERATION_POLICY_VERSION,
} from "@/domain/generation";

const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

const musicRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.music,
};
const signalRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.signalProcessing,
};
const evolutionRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.evolution,
};

interface Env {
  database: DemoDatabase;
  raw: Awaited<ReturnType<DemoDatabase["open"]>>;
  simulator: GenerationSimulator;
  repo: MockGenerationRepository;
  repoOptions: ConstructorParameters<typeof MockGenerationRepository>[0];
  graph: MockGraphRepository;
  learning: MockLearningRepository;
  research: MockResearchRepository;
  setTime(iso: string): void;
  advanceToTerminal(
    jobId: string,
    repoOverride?: MockGenerationRepository,
  ): Promise<{
    job: Awaited<ReturnType<MockGenerationRepository["getJob"]>>;
    states: string[];
  }>;
  advanceToPublishing(jobId: string): Promise<void>;
}

async function withEnv<T>(
  fn: (env: Env) => Promise<T>,
  options: { quotaAllowance?: number } = {},
): Promise<T> {
  const database = new DemoDatabase(`symposium-fe06-r1-${crypto.randomUUID()}`);
  const raw = await database.open();
  await initializeDemoData(raw);
  const simulator = new GenerationSimulator();
  let currentTime = Date.parse("2026-12-20T10:00:00.000Z");
  const now = () => new Date((currentTime += 1000)).toISOString();
  const baseOptions = {
    database,
    workspaceId: demoIds.workspaceA,
    userId: demoIds.userA,
  } as const;
  const repoOptions = {
    ...baseOptions,
    now,
    simulator,
    phaseDelayMs: 60_000,
    quotaAllowance: options.quotaAllowance ?? 100,
  };
  const repo = new MockGenerationRepository(repoOptions);
  const graph = new MockGraphRepository({ ...baseOptions, now });
  const learning = new MockLearningRepository({ ...baseOptions, now });
  const research = new MockResearchRepository({ ...baseOptions, now });

  function isActive(job: Awaited<ReturnType<MockGenerationRepository["getJob"]>>) {
    return [
      "queued",
      "retrieving",
      "generating",
      "validating",
      "publishing",
      "retry_wait",
    ].includes(job.state);
  }

  async function advanceToTerminal(
    jobId: string,
    repoOverride?: MockGenerationRepository,
  ) {
    const activeRepo = repoOverride ?? repo;
    const states: string[] = [];
    let job = await activeRepo.getJob(jobId);
    states.push(job.state);
    for (let i = 0; i < 25 && isActive(job); i += 1) {
      job = await activeRepo.advanceJob(jobId);
      states.push(job.state);
    }
    return { job, states };
  }

  async function advanceToPublishing(jobId: string) {
    let job = await repo.getJob(jobId);
    for (let i = 0; i < 15 && job.state !== "publishing"; i += 1) {
      job = await repo.advanceJob(jobId);
    }
    expect(job.state).toBe("publishing");
  }

  try {
    return await fn({
      database,
      raw,
      simulator,
      repo,
      repoOptions,
      graph,
      learning,
      research,
      setTime: (iso) => {
        currentTime = Date.parse(iso);
      },
      advanceToTerminal,
      advanceToPublishing,
    });
  } finally {
    await database.delete();
  }
}

async function createObservation(
  graph: MockGraphRepository,
  title: string,
) {
  return graph.createObservation(
    { kind: "observation", title },
    mutation(),
  );
}

describe("FE-06-R1 simulated quotas and cache", () => {
  it("tracks available, approaching and exhausted simulated quota states across consumption", async () => {
    await withEnv(
      async (env) => {
        const initial = await env.repo.getQuota();
        expect(initial).toMatchObject({
          scope: "simulated-actor-period",
          simulated: true,
          period: "utc-day",
          allowance: 2,
          used: 0,
          reserved: 0,
          remaining: 2,
          state: "available",
          canGenerate: true,
          workspaceUsed: 0,
          workspaceReserved: 0,
        });
        expect(initial.resetsAt).toBe("2026-12-21T00:00:00.000Z");

        const job1 = await env.repo.createJob(
          { operation: "observation", target: musicRef },
          mutation(),
        );
        expect(job1.cacheStatus).toBe("miss");
        let quota = await env.repo.getQuota();
        expect(quota).toMatchObject({
          used: 0,
          reserved: 1,
          remaining: 1,
          state: "approaching",
          canGenerate: true,
          workspaceReserved: 1,
        });
        const first = await env.advanceToTerminal(job1.id);
        expect(first.job.state).toBe("succeeded");
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({
          used: 1,
          reserved: 0,
          remaining: 1,
          state: "approaching",
          canGenerate: true,
          workspaceUsed: 1,
          workspaceReserved: 0,
        });

        const job2 = await env.repo.createJob(
          { operation: "observation", target: evolutionRef },
          mutation(),
        );
        const second = await env.advanceToTerminal(job2.id);
        expect(second.job.state).toBe("succeeded");
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({
          used: 2,
          reserved: 0,
          remaining: 0,
          state: "exhausted",
          canGenerate: false,
          workspaceUsed: 2,
        });

        // Quota exhaustion rejects fresh generation at the repository boundary
        // without creating a job, idempotency record or cache entry.
        const beforeJobs = (await env.raw.getAll("generationJobs")).length;
        const beforeIdem = (await env.raw.getAll("idempotency")).length;
        const beforeCache = (await env.raw.getAll("generationCache")).length;
        await expect(
          env.repo.createJob(
            { operation: "observation", target: signalRef },
            mutation(),
          ),
        ).rejects.toSatisfy(isSimulatedQuotaExhaustedError);
        expect((await env.raw.getAll("generationJobs")).length).toBe(beforeJobs);
        expect((await env.raw.getAll("idempotency")).length).toBe(beforeIdem);
        expect((await env.raw.getAll("generationCache")).length).toBe(
          beforeCache,
        );
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === signalRef.id,
          ),
        ).toHaveLength(0);

        // Existing research remains accessible while quota is exhausted.
        const learning = await env.learning.getLearning(musicRef);
        expect(learning.stage1).not.toBeNull();
        expect(learning.stage2.state).toBe("locked");
      },
      { quotaAllowance: 2 },
    );
  });

  it("persists consumed quota and cache across reopen/reload and resets only on demo reset or next UTC day", async () => {
    const name = `symposium-fe06-r1-persist-${crypto.randomUUID()}`;
    const firstDb = new DemoDatabase(name);
    const raw = await firstDb.open();
    await initializeDemoData(raw);
    const simulator = new GenerationSimulator();
    let currentTime = Date.parse("2026-12-20T10:00:00.000Z");
    const now = () => new Date((currentTime += 1000)).toISOString();
    const repoOptions = {
      database: firstDb,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
      now,
      simulator,
      phaseDelayMs: 60_000,
      quotaAllowance: 2,
    };
    const firstRepo = new MockGenerationRepository(repoOptions);
    const job = await firstRepo.createJob(
      { operation: "observation", target: musicRef },
      mutation(),
    );
    for (let i = 0; i < 20; i += 1) {
      const current = await firstRepo.advanceJob(job.id);
      if (current.state === "succeeded") break;
    }
    const before = await firstRepo.getQuota();
    expect(before).toMatchObject({ allowance: 2, used: 1, remaining: 1 });
    const cacheBefore = await raw.getAll("generationCache");
    expect(cacheBefore).toHaveLength(1);

    await firstDb.close();

    const reopenedDb = new DemoDatabase(name);
    const reopenedRepo = new MockGenerationRepository({
      ...repoOptions,
      database: reopenedDb,
      // Different config must not silently refill an existing period bucket.
      quotaAllowance: 5,
    });
    try {
      const after = await reopenedRepo.getQuota();
      expect(after).toMatchObject({
        allowance: 2,
        used: 1,
        reserved: 0,
        remaining: 1,
        state: "approaching",
      });

      // Cache entry also persists across reload.
      const graph = new MockGraphRepository({
        database: reopenedDb,
        workspaceId: demoIds.workspaceA,
        userId: demoIds.userA,
        now,
      });
      const secondLight = await createObservation(graph, "Music");
      const hitJob = await reopenedRepo.createJob(
        { operation: "observation", target: { type: "observation", id: secondLight.id } },
        mutation(),
      );
      expect(hitJob.cacheStatus).toBe("hit");
      const afterHit = await reopenedRepo.getQuota();
      expect(afterHit).toMatchObject({ allowance: 2, used: 1, remaining: 1 });

      // Demo reset restores the configured demo allowance for the period.
      simulator.setQuotaAllowance(2);
      await reopenedRepo.resetQuota();
      const resetQuota = await reopenedRepo.getQuota();
      expect(resetQuota).toMatchObject({
        allowance: 2,
        used: 0,
        reserved: 0,
        remaining: 2,
        state: "available",
        canGenerate: true,
      });

      // Next UTC day creates a fresh period bucket automatically.
      currentTime = Date.parse("2026-12-21T00:00:05.000Z");
      const nextDay = await reopenedRepo.getQuota();
      expect(nextDay.periodKey).toBe("2026-12-21");
      expect(nextDay).toMatchObject({
        allowance: 2,
        used: 0,
        reserved: 0,
        remaining: 2,
        resetsAt: "2026-12-22T00:00:00.000Z",
      });
    } finally {
      await reopenedDb.close();
      await reopenedDb.delete();
    }
  });

  it("scopes quota by actor while shared actor allowance follows the actor across workspaces", async () => {
    await withEnv(
      async (env) => {
        const job = await env.repo.createJob(
          { operation: "observation", target: musicRef },
          mutation(),
        );
        const done = await env.advanceToTerminal(job.id);
        expect(done.job.state).toBe("succeeded");
        const quotaA = await env.repo.getQuota();
        expect(quotaA).toMatchObject({ used: 1, remaining: 0, state: "exhausted" });

        // Another actor has an independent allowance.
        const otherActorRepo = new MockGenerationRepository({
          ...env.repoOptions,
          workspaceId: demoIds.workspaceB,
          userId: demoIds.userB,
        });
        const otherActorQuota = await otherActorRepo.getQuota();
        expect(otherActorQuota).toMatchObject({
          allowance: 1,
          used: 0,
          remaining: 1,
          state: "available",
          workspaceUsed: 0,
        });

        // The same actor cannot bypass the applicable limit by switching to
        // another workspace: the actor-period bucket follows the actor, while
        // workspace attribution remains separate.
        const graphB = new MockGraphRepository({
          database: env.database,
          workspaceId: demoIds.workspaceB,
          userId: demoIds.userA,
          now: env.repoOptions.now,
        });
        const workspaceBObservation = await graphB.createObservation(
          { kind: "observation", title: "Music" },
          mutation(),
        );
        const sameActorWorkspaceBRepo = new MockGenerationRepository({
          ...env.repoOptions,
          workspaceId: demoIds.workspaceB,
          userId: demoIds.userA,
        });
        const quotaB = await sameActorWorkspaceBRepo.getQuota();
        expect(quotaB).toMatchObject({
          used: 1,
          remaining: 0,
          state: "exhausted",
          workspaceUsed: 0,
          workspaceReserved: 0,
        });
        await expect(
          sameActorWorkspaceBRepo.createJob(
            {
              operation: "observation",
              target: { type: "observation", id: workspaceBObservation.id },
            },
            mutation(),
          ),
        ).rejects.toSatisfy(isSimulatedQuotaExhaustedError);
      },
      { quotaAllowance: 1 },
    );
  });

  it("does not consume allowance repeatedly on idempotent replay or active-job deduplication", async () => {
    await withEnv(
      async (env) => {
        const key = `r1-idem-${crypto.randomUUID()}`;
        const input = { operation: "observation" as const, target: musicRef };
        const first = await env.repo.createJob(input, { idempotencyKey: key });
        const replay = await env.repo.createJob(input, { idempotencyKey: key });
        const deduped = await env.repo.createJob(input, mutation());
        expect(replay.id).toBe(first.id);
        expect(deduped.id).toBe(first.id);
        let quota = await env.repo.getQuota();
        expect(quota).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 1,
          remaining: 1,
        });
        const done = await env.advanceToTerminal(first.id);
        expect(done.job.state).toBe("succeeded");
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({ used: 1, reserved: 0, remaining: 1 });
        const replayAfter = await env.repo.createJob(input, {
          idempotencyKey: key,
        });
        expect(replayAfter.id).toBe(first.id);
        expect(replayAfter.revisionId).toBe(done.job.revisionId);
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({ used: 1, reserved: 0, remaining: 1 });
        expect((await env.raw.getAll("generationJobs")).length).toBe(1);
        expect((await env.raw.getAll("revisions")).filter((r) => r.entityId === musicRef.id)).toHaveLength(1);
      },
      { quotaAllowance: 2 },
    );
  });

  it("enforces the final allowance atomically across concurrent requests from two repositories", async () => {
    await withEnv(
      async (env) => {
        const repo2 = new MockGenerationRepository(env.repoOptions);
        const results = await Promise.allSettled([
          env.repo.createJob(
            { operation: "observation", target: musicRef },
            mutation(),
          ),
          repo2.createJob(
            { operation: "observation", target: evolutionRef },
            mutation(),
          ),
        ]);
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        const rejection = (rejected[0] as PromiseRejectedResult).reason;
        expect(isSimulatedQuotaExhaustedError(rejection)).toBe(true);

        const quotaReserved = await env.repo.getQuota();
        expect(quotaReserved).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 1,
          remaining: 0,
          state: "exhausted",
        });
        const jobs = await env.raw.getAll("generationJobs");
        expect(jobs).toHaveLength(1);
        const winner = (fulfilled[0] as PromiseFulfilledResult<{ id: string; target: EntityRef }>).value;
        const done = await env.advanceToTerminal(winner.id);
        expect(done.job.state).toBe("succeeded");
        const quotaUsed = await env.repo.getQuota();
        expect(quotaUsed).toMatchObject({
          allowance: 1,
          used: 1,
          reserved: 0,
          remaining: 0,
          state: "exhausted",
        });
        const revisions = await env.raw.getAll("revisions");
        expect(
          revisions.filter((r) => r.entityId === winner.target.id),
        ).toHaveLength(1);
        const loserRef = winner.target.id === musicRef.id ? evolutionRef : musicRef;
        expect(
          revisions.filter((r) => r.entityId === loserRef.id),
        ).toHaveLength(0);
      },
      { quotaAllowance: 1 },
    );
  });

  it("releases reservations on validation/publication failure and cancellation, rechecks quota on retry, and prevents over-consumption", async () => {
    await withEnv(
      async (env) => {
        // Validation failure releases; retry re-reserves and consumes once.
        env.simulator.failNext("validation");
        const job = await env.repo.createJob(
          { operation: "observation", target: musicRef },
          mutation(),
        );
        const failed = await env.advanceToTerminal(job.id);
        expect(failed.job).toMatchObject({
          state: "failed",
          safeErrorCode: "invalid_content",
        });
        let quota = await env.repo.getQuota();
        expect(quota).toMatchObject({ used: 0, reserved: 0, remaining: 2 });
        const recordFailed = (await env.raw.getAll("generationJobs"))[0];
        expect(recordFailed?.quotaState).toBe("released");
        expect((await env.raw.getAll("generationCache")).length).toBe(0);

        await env.repo.retryJob(job.id);
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({ used: 0, reserved: 1, remaining: 1 });
        const retried = await env.advanceToTerminal(job.id);
        expect(retried.job.state).toBe("succeeded");
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({ used: 1, reserved: 0, remaining: 1 });

        // Publication failure rolls back staged cache/quota writes and
        // releases the reservation; retry publishes exactly once.
        env.simulator.failNext("publication");
        const job2 = await env.repo.createJob(
          { operation: "observation", target: evolutionRef },
          mutation(),
        );
        const pubFailed = await env.advanceToTerminal(job2.id);
        expect(pubFailed.job).toMatchObject({
          state: "failed",
          safeErrorCode: "publication_failed",
          retryable: true,
        });
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({ used: 1, reserved: 0, remaining: 1 });
        expect(
          (await env.raw.getAll("generationCache")).filter(
            (record) => record.fixtureKey === "obs:evolution",
          ),
        ).toHaveLength(0);
        await env.repo.retryJob(job2.id);
        const retriedJob2 = await env.advanceToTerminal(job2.id);
        expect(retriedJob2.job.state).toBe("succeeded");
        quota = await env.repo.getQuota();
        expect(quota).toMatchObject({ used: 2, reserved: 0, remaining: 0 });
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === evolutionRef.id,
          ),
        ).toHaveLength(1);

        // Cancellation before publication releases the reservation.
        env.simulator.setQuotaAllowance(1);
        await env.repo.resetQuota();
        env.simulator.holdBeforePublish();
        const cancelJob = await env.repo.createJob(
          { operation: "observation", target: signalRef },
          mutation(),
        );
        await env.advanceToPublishing(cancelJob.id);
        let cancelQuota = await env.repo.getQuota();
        expect(cancelQuota).toMatchObject({ used: 0, reserved: 1, remaining: 0 });
        await env.repo.cancelJob(cancelJob.id);
        env.simulator.releaseHeldGeneration();
        await env.repo.advanceJob(cancelJob.id);
        cancelQuota = await env.repo.getQuota();
        expect(cancelQuota).toMatchObject({ used: 0, reserved: 0, remaining: 1 });
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === signalRef.id,
          ),
        ).toHaveLength(0);
        const jobAfterCancel = (await env.raw.getAll("generationJobs")).find(
          (record) => record.id === cancelJob.id,
        );
        expect(jobAfterCancel?.quotaState).toBe("released");

        // Exhausted quota rejects retry without mutating the failed job.
        env.simulator.failNext("validation");
        const failObs = await createObservation(env.graph, "Game Theory");
        const failA = await env.repo.createJob(
          {
            operation: "observation",
            target: { type: "observation", id: failObs.id },
          },
          mutation(),
        );
        expect(failA.cacheStatus).toBe("miss");
        const failedA = await env.advanceToTerminal(failA.id);
        expect(failedA.job.state).toBe("failed");
        const consumeObs = await createObservation(
          env.graph,
          "Public-Key Cryptography",
        );
        const consumeB = await env.repo.createJob(
          {
            operation: "observation",
            target: { type: "observation", id: consumeObs.id },
          },
          mutation(),
        );
        expect(consumeB.cacheStatus).toBe("miss");
        const doneB = await env.advanceToTerminal(consumeB.id);
        expect(doneB.job.state).toBe("succeeded");
        const exhaustedQuota = await env.repo.getQuota();
        expect(exhaustedQuota).toMatchObject({ used: 1, reserved: 0, remaining: 0 });
        await expect(env.repo.retryJob(failA.id)).rejects.toSatisfy(
          isSimulatedQuotaExhaustedError,
        );
        const stillFailed = (await env.raw.getAll("generationJobs")).find(
          (record) => record.id === failA.id,
        );
        expect(stillFailed?.state).toBe("failed");
        expect(stillFailed?.quotaState).toBe("released");
      },
      { quotaAllowance: 2 },
    );
  });

  it("records a cache miss, then reuses a validated cache hit without consuming quota, with fresh revision-local sources and locked Stage 2", async () => {
    await withEnv(
      async (env) => {
        const firstObs = await createObservation(env.graph, "Light");
        const firstRef: EntityRef = { type: "observation", id: firstObs.id };
        const missJob = await env.repo.createJob(
          {
            operation: "observation",
            target: firstRef,
            expectedEntityVersion: firstObs.version,
          },
          mutation(),
        );
        expect(missJob.cacheStatus).toBe("miss");
        const missDone = await env.advanceToTerminal(missJob.id);
        expect(missDone.job.state).toBe("succeeded");
        expect(missDone.states.slice(0, 5)).toEqual([
          "queued",
          "retrieving",
          "generating",
          "validating",
          "publishing",
        ]);
        const cacheEntries = await env.raw.getAll("generationCache");
        expect(cacheEntries).toHaveLength(1);
        const cacheEntry = cacheEntries[0]!;
        expect(cacheEntry).toMatchObject({
          workspaceId: demoIds.workspaceA,
          requestedBy: demoIds.userA,
          fixtureKey: "obs:light",
          schemaVersion: 1,
          policyVersion: SIMULATED_GENERATION_POLICY_VERSION,
          hitCount: 0,
          lastHitAt: null,
        });
        expect(cacheEntry.document.stage2.coreSolution.blocks.length).toBeGreaterThan(0);
        expect(cacheEntry.document.sources.length).toBeGreaterThanOrEqual(2);

        // Reveal first revision to prove reveal records do not transfer.
        const firstLearning = await env.learning.getLearning(firstRef);
        await env.learning.reveal(firstRef, firstLearning.stage2.revisionId!);
        const firstRevision = (await env.raw.getAll("revisions")).find(
          (revision) => revision.entityId === firstObs.id,
        )!;
        const firstLinks = (await env.raw.getAll("sourceLinks")).filter(
          (link) => link.revisionId === firstRevision.id,
        );
        const firstSourceIds = new Set(firstLinks.map((link) => link.sourceId));

        const quotaBeforeHit = await env.repo.getQuota();
        const secondObs = await createObservation(env.graph, "  LIGHT  ");
        const secondRef: EntityRef = { type: "observation", id: secondObs.id };
        const hitJob = await env.repo.createJob(
          {
            operation: "observation",
            target: secondRef,
            expectedEntityVersion: secondObs.version,
          },
          mutation(),
        );
        expect(hitJob.cacheStatus).toBe("hit");
        const quotaReservedHit = await env.repo.getQuota();
        expect(quotaReservedHit.used).toBe(quotaBeforeHit.used);
        expect(quotaReservedHit.reserved).toBe(0);
        expect(quotaReservedHit.remaining).toBe(quotaBeforeHit.remaining);

        const hitDone = await env.advanceToTerminal(hitJob.id);
        expect(hitDone.job.state).toBe("succeeded");
        expect(hitDone.states).toEqual([
          "queued",
          "validating",
          "publishing",
          "succeeded",
        ]);
        const quotaAfterHit = await env.repo.getQuota();
        expect(quotaAfterHit).toMatchObject({
          allowance: quotaBeforeHit.allowance,
          used: quotaBeforeHit.used,
          reserved: 0,
          remaining: quotaBeforeHit.remaining,
        });
        const jobRecordAfterHit = (await env.raw.getAll("generationJobs")).find(
          (record) => record.id === hitJob.id,
        );
        expect(jobRecordAfterHit?.quotaUnits).toBe(0);
        expect(jobRecordAfterHit?.quotaState).toBe("none");

        const updatedCache = (await env.raw.getAll("generationCache")).find(
          (record) => record.key === cacheEntry.key,
        )!;
        expect(updatedCache.hitCount).toBe(1);
        expect(updatedCache.lastHitAt).not.toBeNull();

        const secondRevision = (await env.raw.getAll("revisions")).find(
          (revision) => revision.entityId === secondObs.id,
        )!;
        expect(secondRevision.provenance.cacheStatus).toBe("hit");
        expect(secondRevision.provenance.source).toBe("simulated-demo");
        expect(secondRevision.revisionNo).toBe(1);
        const secondLinks = (await env.raw.getAll("sourceLinks")).filter(
          (link) => link.revisionId === secondRevision.id,
        );
        expect(secondLinks.length).toBeGreaterThanOrEqual(2);
        for (const link of secondLinks) {
          expect(firstSourceIds.has(link.sourceId)).toBe(false);
        }

        // Cached Stage 2 is still locked and reveal records are independent.
        const secondLearning = await env.learning.getLearning(secondRef);
        expect(secondLearning.stage2.state).toBe("locked");
        expect(JSON.stringify(secondLearning)).not.toContain(
          "Established solution (simulated)",
        );
        const secondReveals = (await env.raw.getAll("reveals")).filter(
          (reveal) => reveal.revisionId === secondRevision.id,
        );
        expect(secondReveals).toHaveLength(0);
        const revealedSecond = await env.learning.reveal(
          secondRef,
          secondLearning.stage2.revisionId!,
        );
        expect(revealedSecond.stage2.state).toBe("revealed");
        const reveals = await env.raw.getAll("reveals");
        expect(
          reveals.filter((reveal) => reveal.revisionId === firstRevision.id),
        ).toHaveLength(1);
        expect(
          reveals.filter((reveal) => reveal.revisionId === secondRevision.id),
        ).toHaveLength(1);
      },
      { quotaAllowance: 2 },
    );
  });

  it("keeps cache hits free even when the simulated allowance is exhausted, while rejecting cache misses", async () => {
    await withEnv(
      async (env) => {
        const first = await createObservation(env.graph, "Music");
        const firstJob = await env.repo.createJob(
          { operation: "observation", target: { type: "observation", id: first.id } },
          mutation(),
        );
        await env.advanceToTerminal(firstJob.id);
        const exhausted = await env.repo.getQuota();
        expect(exhausted).toMatchObject({
          allowance: 1,
          used: 1,
          remaining: 0,
          state: "exhausted",
        });

        // Cache hit succeeds with exhausted allowance and leaves quota intact.
        const second = await createObservation(env.graph, "Music");
        const hitJob = await env.repo.createJob(
          { operation: "observation", target: { type: "observation", id: second.id } },
          mutation(),
        );
        expect(hitJob.cacheStatus).toBe("hit");
        const hitDone = await env.advanceToTerminal(hitJob.id);
        expect(hitDone.job.state).toBe("succeeded");
        const afterHit = await env.repo.getQuota();
        expect(afterHit).toMatchObject({ used: 1, reserved: 0, remaining: 0 });

        // Cache miss still rejected at boundary.
        await expect(
          env.repo.createJob(
            { operation: "observation", target: signalRef },
            mutation(),
          ),
        ).rejects.toSatisfy(isSimulatedQuotaExhaustedError);
      },
      { quotaAllowance: 1 },
    );
  });

  it("treats corrupt cache payloads as unavailable and stale schema/policy metadata as incompatible, then regenerates and repairs cache", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Wave Phenomena");
      const firstJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: first.id } },
        mutation(),
      );
      await env.advanceToTerminal(firstJob.id);
      let cacheRecord = (await env.raw.getAll("generationCache"))[0]!;

      // Corrupt payload -> unavailable -> fresh generation and repair.
      const corrupt = JSON.parse(JSON.stringify(cacheRecord));
      corrupt.document.stage2.coreSolution = {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: "CORRUPT_CACHE_CANARY_DO_NOT_REUSE" }],
          },
        ],
      };
      corrupt.document.stage2.schemaVersion = 99;
      await env.raw.put("generationCache", corrupt);

      const second = await createObservation(env.graph, "Wave Phenomena");
      const unavailableJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: second.id } },
        mutation(),
      );
      expect(unavailableJob.cacheStatus).toBe("unavailable");
      const unavailableDone = await env.advanceToTerminal(unavailableJob.id);
      expect(unavailableDone.job.state).toBe("succeeded");
      expect(unavailableDone.states).toContain("retrieving");
      expect(unavailableDone.states).toContain("generating");
      const secondRevision = (await env.raw.getAll("revisions")).find(
        (revision) => revision.entityId === second.id,
      )!;
      expect(JSON.stringify(secondRevision.stage2)).not.toContain(
        "CORRUPT_CACHE_CANARY_DO_NOT_REUSE",
      );
      cacheRecord = (await env.raw.getAll("generationCache"))[0]!;
      expect(cacheRecord.schemaVersion).toBe(1);
      expect(cacheRecord.document.stage2.schemaVersion).toBe(1);

      // Stale policy/schema metadata -> incompatible -> fresh generation.
      const stale = JSON.parse(JSON.stringify(cacheRecord));
      stale.policyVersion = "legacy-policy";
      stale.schemaVersion = 0;
      await env.raw.put("generationCache", stale);
      const third = await createObservation(env.graph, "Wave Phenomena");
      const incompatibleJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: third.id } },
        mutation(),
      );
      expect(incompatibleJob.cacheStatus).toBe("incompatible");
      const incompatibleDone = await env.advanceToTerminal(incompatibleJob.id);
      expect(incompatibleDone.job.state).toBe("succeeded");
      expect(incompatibleDone.states).toContain("retrieving");
      const repaired = (await env.raw.getAll("generationCache"))[0]!;
      expect(repaired.policyVersion).toBe(SIMULATED_GENERATION_POLICY_VERSION);
      expect(repaired.schemaVersion).toBe(1);

      // Direct validator rejects cross-workspace audience mismatches.
      const cross: CacheValidationResult = validateGenerationCacheRecord(
        repaired,
        {
          workspaceId: demoIds.workspaceB,
          userId: demoIds.userB,
          entityType: "observation",
          fixtureKey: "obs:wave phenomena",
          canonicalIdentity: repaired.canonicalIdentity ?? "",
        },
      );
      expect(cross.status).toBe("incompatible");
    });
  });

  it("invalidates cached research after relevant Observation input changes or Connection membership changes", async () => {
    await withEnv(async (env) => {
      // Observation title change invalidates the previous key.
      const obs = await createObservation(env.graph, "Music");
      const obsRef: EntityRef = { type: "observation", id: obs.id };
      const firstJob = await env.repo.createJob(
        { operation: "observation", target: obsRef },
        mutation(),
      );
      expect(firstJob.cacheStatus).toBe("miss");
      await env.advanceToTerminal(firstJob.id);
      expect((await env.raw.getAll("generationCache")).length).toBe(1);

      const obsAfterGeneration = await env.graph.getObservation(obs.id);
      const updatedObs = await env.graph.updateObservation(obs.id, {
        expectedVersion: obsAfterGeneration.version,
        title: "Wave Phenomena",
      });
      const invalidatedJob = await env.repo.createJob(
        {
          operation: "observation",
          target: obsRef,
          expectedEntityVersion: updatedObs.version,
        },
        mutation(),
      );
      expect(invalidatedJob.cacheStatus).toBe("invalidated");
      const invalidatedDone = await env.advanceToTerminal(invalidatedJob.id);
      expect(invalidatedDone.job.state).toBe("succeeded");
      const obsRevisions = (await env.raw.getAll("revisions"))
        .filter((revision) => revision.entityId === obs.id)
        .sort((a, b) => a.revisionNo - b.revisionNo);
      expect(obsRevisions).toHaveLength(2);
      expect(obsRevisions[0]?.provenance.fixtureKey).toBe("obs:music");
      expect(obsRevisions[1]?.provenance.fixtureKey).toBe("obs:wave phenomena");
      expect(obsRevisions[1]?.provenance.cacheStatus).toBe("invalidated");
      expect((await env.raw.getAll("generationCache")).length).toBe(2);

      // Connection membership/order change creates a new cache identity and
      // cannot reuse outdated relationship research as current.
      const connection = await env.graph.createConnection(
        {
          kind: "connection",
          title: "Cache membership invalidation",
          memberIds: [demoIds.observations.light, demoIds.observations.music],
        },
        mutation(),
      );
      const connRef: EntityRef = { type: "connection", id: connection.id };
      const connJob = await env.repo.createJob(
        { operation: "connection", target: connRef },
        mutation(),
      );
      expect(connJob.cacheStatus).toBe("miss");
      await env.advanceToTerminal(connJob.id);
      const beforeMembershipRevisions = (await env.raw.getAll("revisions"))
        .filter((revision) => revision.entityId === connection.id);
      expect(beforeMembershipRevisions).toHaveLength(1);
      const beforeSnapshot = JSON.stringify(beforeMembershipRevisions[0]);

      const connAfterGeneration = await env.graph.getConnection(connection.id);
      const reordered = await env.graph.updateConnection(connection.id, {
        expectedVersion: connAfterGeneration.version,
        memberIds: [demoIds.observations.music, demoIds.observations.light],
      });
      const connInvalidated = await env.repo.createJob(
        {
          operation: "connection",
          target: connRef,
          expectedEntityVersion: reordered.version,
        },
        mutation(),
      );
      expect(connInvalidated.cacheStatus).toBe("invalidated");
      const connDone = await env.advanceToTerminal(connInvalidated.id);
      expect(connDone.job.state).toBe("succeeded");
      const connRevisions = (await env.raw.getAll("revisions"))
        .filter((revision) => revision.entityId === connection.id)
        .sort((a, b) => a.revisionNo - b.revisionNo);
      expect(connRevisions).toHaveLength(2);
      expect(JSON.stringify(connRevisions[0])).toBe(beforeSnapshot);
      expect(connRevisions[1]?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.music,
        demoIds.observations.light,
      ]);
      expect(connRevisions[1]?.provenance.cacheStatus).toBe("invalidated");
    });
  });

  it("bypasses cache on explicit regeneration, preserves historical revisions/reveals, and keeps new revisions locked with fresh sources", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Fourier Analysis");
      const firstRef: EntityRef = { type: "observation", id: first.id };
      const miss = await env.repo.createJob(
        { operation: "observation", target: firstRef },
        mutation(),
      );
      expect(miss.cacheStatus).toBe("miss");
      await env.advanceToTerminal(miss.id);
      const rev1 = (await env.raw.getAll("revisions")).find(
        (revision) => revision.entityId === first.id,
      )!;
      const learning = await env.learning.getLearning(firstRef);
      await env.learning.reveal(firstRef, learning.stage2.revisionId!);
      const rev1Before = JSON.stringify(rev1);
      const rev1Links = (await env.raw.getAll("sourceLinks")).filter(
        (link) => link.revisionId === rev1.id,
      );
      const rev1SourceIds = new Set(rev1Links.map((link) => link.sourceId));

      const currentObservation = await env.graph.getObservation(first.id);
      const bypass = await env.repo.createJob(
        {
          operation: "refresh",
          target: firstRef,
          expectedEntityVersion: currentObservation.version,
        },
        mutation(),
      );
      expect(bypass.cacheStatus).toBe("bypass");
      const bypassDone = await env.advanceToTerminal(bypass.id);
      expect(bypassDone.job.state).toBe("succeeded");
      expect(bypassDone.states).toContain("generating");
      const revisions = (await env.raw.getAll("revisions"))
        .filter((revision) => revision.entityId === first.id)
        .sort((a, b) => a.revisionNo - b.revisionNo);
      expect(revisions).toHaveLength(2);
      expect(JSON.stringify(revisions[0])).toBe(rev1Before);
      expect(revisions[1]?.provenance.cacheStatus).toBe("bypass");
      const rev2Links = (await env.raw.getAll("sourceLinks")).filter(
        (link) => link.revisionId === revisions[1]!.id,
      );
      for (const link of rev2Links) {
        expect(rev1SourceIds.has(link.sourceId)).toBe(false);
      }
      const activeLearning = await env.learning.getLearning(firstRef);
      expect(activeLearning.stage2.state).toBe("locked");
      const historical = await env.learning.getRevisionLearning(
        firstRef,
        rev1.id,
      );
      expect(historical.stage2.state).toBe("revealed");

      // Cache remains usable for a different entity with identical inputs.
      const second = await createObservation(env.graph, "Fourier Analysis");
      const hit = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: second.id } },
        mutation(),
      );
      expect(hit.cacheStatus).toBe("hit");
      const hitDone = await env.advanceToTerminal(hit.id);
      expect(hitDone.job.state).toBe("succeeded");
    });
  });

  it("keeps cached Stage 2 and post-reveal source canaries out of locked projections/job DTOs until exact-revision reveal", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Uncertainty Principle");
      const firstRef: EntityRef = { type: "observation", id: first.id };
      const miss = await env.repo.createJob(
        { operation: "observation", target: firstRef },
        mutation(),
      );
      await env.advanceToTerminal(miss.id);
      const cacheRecord = (await env.raw.getAll("generationCache"))[0]!;
      const CACHE_STAGE2_CANARY = "CACHE_STAGE2_CANARY_LOCKED_ONLY";
      const CACHE_POST_SOURCE_TITLE = "CACHE_POST_SOURCE_TITLE_CANARY";
      const cachePostSourceId = crypto.randomUUID();
      const modified = JSON.parse(JSON.stringify(cacheRecord));
      modified.document.stage2.coreSolution = {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: CACHE_STAGE2_CANARY }],
          },
        ],
      };
      modified.document.sources.push({
        id: cachePostSourceId,
        title: CACHE_POST_SOURCE_TITLE,
        url: "https://example.org/cache-canary",
        authors: ["Symposium Demo"],
        publisher: "Symposium Demo (synthetic)",
        publishedAt: null,
        retrievedAt: "2026-12-19T09:00:00.000Z",
        sourceType: "web",
        snippet: "CACHE_POST_SOURCE_META_CANARY",
        visibility: "post_reveal",
        citationKey: "cache-post",
      });
      modified.document.stage2.sourceIds.push(cachePostSourceId);
      await env.raw.put("generationCache", modified);

      // First entity is revealed; its reveal must not transfer to hit entity.
      const firstLearning = await env.learning.getLearning(firstRef);
      await env.learning.reveal(firstRef, firstLearning.stage2.revisionId!);
      expect(
        (await env.raw.getAll("reveals")).filter(
          (reveal) => reveal.revisionId === firstLearning.stage2.revisionId,
        ),
      ).toHaveLength(1);

      const second = await createObservation(env.graph, "Uncertainty Principle");
      const secondRef: EntityRef = { type: "observation", id: second.id };
      const hit = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        mutation(),
      );
      expect(hit.cacheStatus).toBe("hit");
      expect(JSON.stringify(hit)).not.toContain(CACHE_STAGE2_CANARY);
      expect(JSON.stringify(hit)).not.toContain(CACHE_POST_SOURCE_TITLE);
      const hitDone = await env.advanceToTerminal(hit.id);
      expect(hitDone.job.state).toBe("succeeded");
      const jobDtos = await env.repo.listJobs({ target: secondRef });
      const jobDtoJson = JSON.stringify(jobDtos);
      expect(jobDtoJson).not.toContain(CACHE_STAGE2_CANARY);
      expect(jobDtoJson).not.toContain(CACHE_POST_SOURCE_TITLE);
      expect(jobDtoJson).not.toContain("CACHE_POST_SOURCE_META_CANARY");

      const locked = await env.learning.getLearning(secondRef);
      expect(locked.stage2.state).toBe("locked");
      const lockedJson = JSON.stringify(locked);
      expect(lockedJson).not.toContain(CACHE_STAGE2_CANARY);
      expect(lockedJson).not.toContain(CACHE_POST_SOURCE_TITLE);
      expect(lockedJson).not.toContain("CACHE_POST_SOURCE_META_CANARY");

      const summaries = await env.learning.listRevisions(secondRef);
      const summariesJson = JSON.stringify(summaries);
      expect(summariesJson).not.toContain(CACHE_STAGE2_CANARY);
      expect(summariesJson).not.toContain(CACHE_POST_SOURCE_TITLE);

      const secondRevision = (await env.raw.getAll("revisions")).find(
        (revision) => revision.entityId === second.id,
      )!;
      expect((await env.raw.getAll("reveals")).filter(
        (reveal) => reveal.revisionId === secondRevision.id,
      )).toHaveLength(0);

      const revealed = await env.learning.reveal(
        secondRef,
        locked.stage2.revisionId!,
      );
      expect(revealed.stage2.state).toBe("revealed");
      const revealedJson = JSON.stringify(revealed);
      expect(revealedJson).toContain(CACHE_STAGE2_CANARY);
      expect(revealedJson).toContain(CACHE_POST_SOURCE_TITLE);
      const reveals = await env.raw.getAll("reveals");
      expect(
        reveals.filter((reveal) => reveal.revisionId === secondRevision.id),
      ).toHaveLength(1);
      expect(
        reveals.filter(
          (reveal) => reveal.revisionId === firstLearning.stage2.revisionId,
        ),
      ).toHaveLength(1);
    });
  });

  it("prevents duplicate cache-hit publication, rolls back failed cache-hit publication, and respects cancellation/membership/archive races", async () => {
    await withEnv(async (env) => {
      // Seed a valid cache entry.
      const seedObs = await createObservation(env.graph, "Game Theory");
      const seedJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: seedObs.id } },
        mutation(),
      );
      await env.advanceToTerminal(seedJob.id);

      // Same idempotency key replay on a hit job cannot duplicate revision.
      const hit = await createObservation(env.graph, "Game Theory");
      const hitRef: EntityRef = { type: "observation", id: hit.id };
      const hitKey = `r1-hit-${crypto.randomUUID()}`;
      const hitJob = await env.repo.createJob(
        { operation: "observation", target: hitRef },
        { idempotencyKey: hitKey },
      );
      expect(hitJob.cacheStatus).toBe("hit");
      const hitReplay = await env.repo.createJob(
        { operation: "observation", target: hitRef },
        { idempotencyKey: hitKey },
      );
      expect(hitReplay.id).toBe(hitJob.id);
      const hitDone = await env.advanceToTerminal(hitJob.id);
      expect(hitDone.job.state).toBe("succeeded");
      const replayAfterDone = await env.repo.createJob(
        { operation: "observation", target: hitRef },
        { idempotencyKey: hitKey },
      );
      expect(replayAfterDone.revisionId).toBe(hitDone.job.revisionId);
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === hit.id,
        ),
      ).toHaveLength(1);
      const cacheAfterHit = (await env.raw.getAll("generationCache"))[0]!;
      expect(cacheAfterHit.hitCount).toBe(1);

      // Concurrent cache-hit publications for two different entities both
      // validate/publish with fresh sources and increment hitCount exactly twice.
      const hitA = await createObservation(env.graph, "Game Theory");
      const hitB = await createObservation(env.graph, "Game Theory");
      const jobA = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: hitA.id } },
        mutation(),
      );
      const jobB = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: hitB.id } },
        mutation(),
      );
      expect(jobA.cacheStatus).toBe("hit");
      expect(jobB.cacheStatus).toBe("hit");
      await Promise.all([
        env.advanceToTerminal(jobA.id),
        env.advanceToTerminal(jobB.id),
      ]);
      const cacheAfterConcurrent = (await env.raw.getAll("generationCache"))[0]!;
      expect(cacheAfterConcurrent.hitCount).toBe(3);
      const revA = (await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === hitA.id,
      );
      const revB = (await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === hitB.id,
      );
      expect(revA).toHaveLength(1);
      expect(revB).toHaveLength(1);
      const linkSourcesA = new Set(
        (await env.raw.getAll("sourceLinks"))
          .filter((link) => link.revisionId === revA[0]!.id)
          .map((link) => link.sourceId),
      );
      for (const link of (await env.raw.getAll("sourceLinks")).filter(
        (link) => link.revisionId === revB[0]!.id,
      )) {
        expect(linkSourcesA.has(link.sourceId)).toBe(false);
      }

      // Failed cache-hit publication rolls back hit metadata and quota, then
      // retry succeeds once.
      const hitFail = await createObservation(env.graph, "Game Theory");
      const hitFailRef: EntityRef = { type: "observation", id: hitFail.id };
      env.simulator.failNext("publication");
      const failJob = await env.repo.createJob(
        { operation: "observation", target: hitFailRef },
        mutation(),
      );
      expect(failJob.cacheStatus).toBe("hit");
      const quotaBeforeFail = await env.repo.getQuota();
      const failedHit = await env.advanceToTerminal(failJob.id);
      expect(failedHit.job).toMatchObject({
        state: "failed",
        safeErrorCode: "publication_failed",
        retryable: true,
      });
      expect((await env.raw.getAll("generationCache"))[0]?.hitCount).toBe(3);
      expect((await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === hitFail.id,
      )).toHaveLength(0);
      expect(await env.repo.getQuota()).toMatchObject({
        used: quotaBeforeFail.used,
        reserved: quotaBeforeFail.reserved,
      });
      await env.repo.retryJob(failJob.id);
      const retriedHit = await env.advanceToTerminal(failJob.id);
      expect(retriedHit.job.state).toBe("succeeded");
      expect((await env.raw.getAll("generationCache"))[0]?.hitCount).toBe(4);
      expect((await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === hitFail.id,
      )).toHaveLength(1);

      // Cache-hit publication vs cancellation.
      const hitCancel = await createObservation(env.graph, "Game Theory");
      env.simulator.holdBeforePublish();
      const cancelJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: hitCancel.id } },
        mutation(),
      );
      await env.advanceToPublishing(cancelJob.id);
      await env.repo.cancelJob(cancelJob.id);
      env.simulator.releaseHeldGeneration();
      await env.repo.advanceJob(cancelJob.id);
      expect((await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === hitCancel.id,
      )).toHaveLength(0);
      expect((await env.raw.getAll("generationCache"))[0]?.hitCount).toBe(4);

      // Membership change during cache-hit Connection publication.
      const connA = await env.graph.createConnection(
        {
          kind: "connection",
          title: "Cached connection seed",
          memberIds: [demoIds.observations.light, demoIds.observations.music],
        },
        mutation(),
      );
      const connASeed = await env.repo.createJob(
        { operation: "connection", target: { type: "connection", id: connA.id } },
        mutation(),
      );
      expect(connASeed.cacheStatus).toBe("miss");
      await env.advanceToTerminal(connASeed.id);
      const cacheBeforeConnHit = (await env.raw.getAll("generationCache")).find(
        (record) => record.fixtureKey === "conn:light|music",
      )!;
      const connB = await env.graph.createConnection(
        {
          kind: "connection",
          title: "Cached connection hit",
          memberIds: [demoIds.observations.light, demoIds.observations.music],
        },
        mutation(),
      );
      env.simulator.holdBeforePublish();
      const connHit = await env.repo.createJob(
        { operation: "connection", target: { type: "connection", id: connB.id } },
        mutation(),
      );
      expect(connHit.cacheStatus).toBe("hit");
      await env.advanceToPublishing(connHit.id);
      await env.graph.updateConnection(connB.id, {
        expectedVersion: connB.version,
        memberIds: [demoIds.observations.music, demoIds.observations.light],
      });
      env.simulator.releaseHeldGeneration();
      const connHitFailed = await env.advanceToTerminal(connHit.id);
      expect(connHitFailed.job).toMatchObject({
        state: "failed",
        safeErrorCode: "membership_changed",
        retryable: false,
      });
      expect((await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === connB.id,
      )).toHaveLength(0);
      expect(
        (await env.raw.getAll("generationCache")).find(
          (record) => record.key === cacheBeforeConnHit.key,
        )?.hitCount,
      ).toBe(cacheBeforeConnHit.hitCount);

      // Archived entity cannot publish from cache.
      const archived = await createObservation(env.graph, "Game Theory");
      env.simulator.holdBeforePublish();
      const archivedJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: archived.id } },
        mutation(),
      );
      await env.advanceToPublishing(archivedJob.id);
      await env.graph.archiveObservation(archived.id, {
        expectedVersion: archived.version,
      });
      env.simulator.releaseHeldGeneration();
      const archivedFailed = await env.advanceToTerminal(archivedJob.id);
      expect(archivedFailed.job).toMatchObject({
        state: "failed",
        safeErrorCode: "entity_archived",
      });
      expect((await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === archived.id,
      )).toHaveLength(0);
    });
  });

  it("does not reuse cache across actors or workspaces", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Information Theory");
      const firstJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: first.id } },
        mutation(),
      );
      await env.advanceToTerminal(firstJob.id);
      expect((await env.raw.getAll("generationCache")).length).toBe(1);
      const firstCacheKey = (await env.raw.getAll("generationCache"))[0]!.cacheKey;

      const otherActorRepo = new MockGenerationRepository({
        ...env.repoOptions,
        workspaceId: demoIds.workspaceA,
        userId: demoIds.userB,
      });
      const otherActorGraph = new MockGraphRepository({
        database: env.database,
        workspaceId: demoIds.workspaceA,
        userId: demoIds.userB,
        now: env.repoOptions.now,
      });
      const otherActorObs = await otherActorGraph.createObservation(
        { kind: "observation", title: "Information Theory" },
        mutation(),
      );
      const otherActorJob = await otherActorRepo.createJob(
        {
          operation: "observation",
          target: { type: "observation", id: otherActorObs.id },
        },
        mutation(),
      );
      expect(otherActorJob.cacheStatus).toBe("miss");
      await env.advanceToTerminal(otherActorJob.id, otherActorRepo);
      const otherCache = (await env.raw.getAll("generationCache")).find(
        (record) => record.requestedBy === demoIds.userB,
      );
      expect(otherCache).toBeDefined();
      expect(otherCache?.cacheKey).not.toBe(firstCacheKey);
      expect(otherCache?.workspaceId).toBe(demoIds.workspaceA);

      const workspaceBRepo = new MockGenerationRepository({
        ...env.repoOptions,
        workspaceId: demoIds.workspaceB,
        userId: demoIds.userB,
      });
      const workspaceBGraph = new MockGraphRepository({
        database: env.database,
        workspaceId: demoIds.workspaceB,
        userId: demoIds.userB,
        now: env.repoOptions.now,
      });
      const workspaceBObs = await workspaceBGraph.createObservation(
        { kind: "observation", title: "Information Theory" },
        mutation(),
      );
      const workspaceBJob = await workspaceBRepo.createJob(
        {
          operation: "observation",
          target: { type: "observation", id: workspaceBObs.id },
        },
        mutation(),
      );
      expect(workspaceBJob.cacheStatus).toBe("miss");
      const workspaceBDone = await env.advanceToTerminal(
        workspaceBJob.id,
        workspaceBRepo,
      );
      expect(workspaceBDone.job.state).toBe("succeeded");
      expect(
        (await env.raw.getAll("generationCache")).filter(
          (record) => record.workspaceId === demoIds.workspaceB,
        ),
      ).toHaveLength(1);
    });
  });

  it("rejects cache corruption discovered between lookup and publication, then repairs cache on fresh generation", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Light");
      const firstJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: first.id } },
        mutation(),
      );
      await env.advanceToTerminal(firstJob.id);
      const cacheRecord = (await env.raw.getAll("generationCache"))[0]!;
      const quotaBefore = await env.repo.getQuota();
      const CORRUPT_AFTER_LOOKUP_CANARY = "CORRUPT_AFTER_LOOKUP_CANARY";

      const second = await createObservation(env.graph, "Light");
      const secondRef: EntityRef = { type: "observation", id: second.id };
      env.simulator.holdBeforePublish();
      const hitJob = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        mutation(),
      );
      expect(hitJob.cacheStatus).toBe("hit");
      await env.advanceToPublishing(hitJob.id);
      const corrupted = JSON.parse(JSON.stringify(cacheRecord));
      corrupted.document.stage2.schemaVersion = 99;
      corrupted.document.stage2.coreSolution = {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: CORRUPT_AFTER_LOOKUP_CANARY }],
          },
        ],
      };
      await env.raw.put("generationCache", corrupted);
      env.simulator.releaseHeldGeneration();
      const failed = await env.advanceToTerminal(hitJob.id);
      expect(failed.job).toMatchObject({
        state: "failed",
        safeErrorCode: "cache_unavailable",
        retryable: false,
      });
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === second.id,
        ),
      ).toHaveLength(0);
      expect((await env.graph.getObservation(second.id)).activeRevisionId).toBeNull();
      expect(
        (await env.raw.getAll("sourceLinks")).filter(
          (link) => link.entityId === second.id,
        ),
      ).toHaveLength(0);
      expect((await env.raw.getAll("generationCache"))[0]?.hitCount).toBe(0);
      const quotaAfterFail = await env.repo.getQuota();
      expect(quotaAfterFail.used).toBe(quotaBefore.used);
      expect(quotaAfterFail.reserved).toBe(0);

      // Next request sees the corrupt entry as unavailable, regenerates fresh
      // content (consuming quota) and repairs the cache.
      const freshJob = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        mutation(),
      );
      expect(freshJob.cacheStatus).toBe("unavailable");
      const freshDone = await env.advanceToTerminal(freshJob.id);
      expect(freshDone.job.state).toBe("succeeded");
      const secondRevisions = (await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === second.id,
      );
      expect(secondRevisions).toHaveLength(1);
      expect(JSON.stringify(secondRevisions[0])).not.toContain(
        CORRUPT_AFTER_LOOKUP_CANARY,
      );
      const repaired = (await env.raw.getAll("generationCache"))[0]!;
      expect(repaired.schemaVersion).toBe(1);
      expect(repaired.document.stage2.schemaVersion).toBe(1);
      expect(repaired.canonicalIdentity).toBeDefined();
      expect((await env.graph.getObservation(second.id)).activeRevisionId).toBe(
        secondRevisions[0]!.id,
      );
      const links = (await env.raw.getAll("sourceLinks")).filter(
        (link) => link.revisionId === secondRevisions[0]!.id,
      );
      expect(links.length).toBeGreaterThanOrEqual(2);
      const quotaAfterRepair = await env.repo.getQuota();
      expect(quotaAfterRepair.used).toBe(quotaBefore.used + 1);
      expect(quotaAfterRepair.reserved).toBe(0);
    });
  });

  it("recovers a cache-hit publication across reload using a fresh repository instance", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Game Theory");
      const firstJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: first.id } },
        mutation(),
      );
      await env.advanceToTerminal(firstJob.id);
      const firstRevision = (await env.raw.getAll("revisions")).find(
        (revision) => revision.entityId === first.id,
      )!;
      const firstSourceIds = new Set(
        (await env.raw.getAll("sourceLinks"))
          .filter((link) => link.revisionId === firstRevision.id)
          .map((link) => link.sourceId),
      );
      const quotaBefore = await env.repo.getQuota();

      const second = await createObservation(env.graph, "Game Theory");
      const secondRef: EntityRef = { type: "observation", id: second.id };
      env.simulator.holdBeforePublish();
      const hitJob = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        mutation(),
      );
      expect(hitJob.cacheStatus).toBe("hit");
      await env.advanceToPublishing(hitJob.id);

      // Simulated reload: new repository instance sharing persisted DB/state.
      const reloaded = new MockGenerationRepository(env.repoOptions);
      env.simulator.releaseHeldGeneration();
      const done = await env.advanceToTerminal(hitJob.id, reloaded);
      expect(done.job.state).toBe("succeeded");
      const revisions = (await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === second.id,
      );
      expect(revisions).toHaveLength(1);
      expect(revisions[0]?.revisionNo).toBe(1);
      expect(
        (await env.graph.getObservation(second.id)).activeRevisionId,
      ).toBe(revisions[0]!.id);
      const links = (await env.raw.getAll("sourceLinks")).filter(
        (link) => link.revisionId === revisions[0]!.id,
      );
      expect(links.length).toBeGreaterThanOrEqual(2);
      for (const link of links) {
        expect(firstSourceIds.has(link.sourceId)).toBe(false);
      }
      const quotaAfter = await env.repo.getQuota();
      expect(quotaAfter).toMatchObject({
        used: quotaBefore.used,
        reserved: 0,
        allowance: quotaBefore.allowance,
      });
      expect((await env.raw.getAll("generationCache"))[0]?.hitCount).toBe(1);
      expect(
        (await env.raw.getAll("reveals")).filter(
          (reveal) => reveal.revisionId === revisions[0]!.id,
        ),
      ).toHaveLength(0);
    });
  });

  it("deduplicates active and replayed cache-hit requests for the same entity without duplicate revision or hit count", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Information Theory");
      const firstJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: first.id } },
        mutation(),
      );
      await env.advanceToTerminal(firstJob.id);

      const second = await createObservation(env.graph, "Information Theory");
      const secondRef: EntityRef = { type: "observation", id: second.id };
      const key = `duplicate-hit-${crypto.randomUUID()}`;
      const hitJob = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        { idempotencyKey: key },
      );
      expect(hitJob.cacheStatus).toBe("hit");
      const activeDedupe = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        mutation(),
      );
      expect(activeDedupe.id).toBe(hitJob.id);
      const replay = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        { idempotencyKey: key },
      );
      expect(replay.id).toBe(hitJob.id);
      const done = await env.advanceToTerminal(hitJob.id);
      expect(done.job.state).toBe("succeeded");
      const replayAfter = await env.repo.createJob(
        { operation: "observation", target: secondRef },
        { idempotencyKey: key },
      );
      expect(replayAfter.id).toBe(hitJob.id);
      expect(replayAfter.revisionId).toBe(done.job.revisionId);
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === second.id,
        ),
      ).toHaveLength(1);
      expect((await env.raw.getAll("generationCache"))[0]?.hitCount).toBe(1);
    });
  });

  it("treats cache records missing canonical identity evidence conservatively and repairs them", async () => {
    await withEnv(async (env) => {
      const first = await createObservation(env.graph, "Music");
      const firstJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: first.id } },
        mutation(),
      );
      await env.advanceToTerminal(firstJob.id);
      const cacheRecord = (await env.raw.getAll("generationCache"))[0]!;
      const LEGACY_NO_IDENTITY_CANARY = "LEGACY_NO_IDENTITY_CANARY";
      const legacy = JSON.parse(JSON.stringify(cacheRecord));
      delete legacy.canonicalIdentity;
      legacy.document.stage2.coreSolution = {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: LEGACY_NO_IDENTITY_CANARY }],
          },
        ],
      };
      await env.raw.put("generationCache", legacy);

      const second = await createObservation(env.graph, "Music");
      const secondJob = await env.repo.createJob(
        { operation: "observation", target: { type: "observation", id: second.id } },
        mutation(),
      );
      expect(secondJob.cacheStatus).toBe("incompatible");
      const done = await env.advanceToTerminal(secondJob.id);
      expect(done.job.state).toBe("succeeded");
      const secondRevision = (await env.raw.getAll("revisions")).find(
        (revision) => revision.entityId === second.id,
      )!;
      expect(JSON.stringify(secondRevision)).not.toContain(
        LEGACY_NO_IDENTITY_CANARY,
      );
      const repaired = (await env.raw.getAll("generationCache"))[0]!;
      expect(repaired.canonicalIdentity).toBeDefined();
      expect(repaired.document.stage2.schemaVersion).toBe(1);
    });
  });
});
