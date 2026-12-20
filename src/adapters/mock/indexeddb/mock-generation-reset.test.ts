import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import {
  isSimulatedQuotaExhaustedError,
  isSimulatedQuotaResetBlockedError,
} from "@/domain/quota";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { GenerationSimulator } from "@/adapters/mock/generation-simulator";

const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

interface Env {
  database: DemoDatabase;
  raw: Awaited<ReturnType<DemoDatabase["open"]>>;
  simulator: GenerationSimulator;
  repo: MockGenerationRepository;
  repoOptions: ConstructorParameters<typeof MockGenerationRepository>[0];
  graph: MockGraphRepository;
  now: () => string;
  setTime(iso: string): void;
  createObservation(title: string): Promise<EntityRef>;
  advanceToState(
    jobId: string,
    state: Awaited<ReturnType<MockGenerationRepository["getJob"]>>["state"],
    repoOverride?: MockGenerationRepository,
  ): Promise<Awaited<ReturnType<MockGenerationRepository["getJob"]>>>;
  advanceToTerminal(
    jobId: string,
    repoOverride?: MockGenerationRepository,
  ): Promise<{
    job: Awaited<ReturnType<MockGenerationRepository["getJob"]>>;
    states: string[];
  }>;
  quotaRecord(): Promise<
    | {
        allowance: number;
        used: number;
        reserved: number;
        periodKey: string;
        workspaceUsage: Record<string, { used: number; reserved: number }>;
      }
    | undefined
  >;
}

async function withEnv<T>(
  fn: (env: Env) => Promise<T>,
  options: { quotaAllowance?: number } = {},
): Promise<T> {
  const database = new DemoDatabase(`symposium-fe06-r2-${crypto.randomUUID()}`);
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
    quotaAllowance: options.quotaAllowance ?? 5,
  };
  const repo = new MockGenerationRepository(repoOptions);
  const graph = new MockGraphRepository({ ...baseOptions, now });

  function isActive(job: { state: string }) {
    return [
      "queued",
      "retrieving",
      "generating",
      "validating",
      "publishing",
      "retry_wait",
    ].includes(job.state);
  }

  async function advanceToState(
    jobId: string,
    state: Awaited<ReturnType<MockGenerationRepository["getJob"]>>["state"],
    repoOverride?: MockGenerationRepository,
  ) {
    const activeRepo = repoOverride ?? repo;
    let job = await activeRepo.getJob(jobId);
    for (let i = 0; i < 20 && job.state !== state && isActive(job); i += 1) {
      job = await activeRepo.advanceJob(jobId);
    }
    expect(job.state).toBe(state);
    return job;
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

  async function createObservation(title: string): Promise<EntityRef> {
    const observation = await graph.createObservation(
      { kind: "observation", title },
      mutation(),
    );
    return { type: "observation", id: observation.id };
  }

  async function quotaRecord() {
    const rows = await raw.getAll("generationQuota");
    return rows.find((record) => record.userId === demoIds.userA) as
      | {
          allowance: number;
          used: number;
          reserved: number;
          periodKey: string;
          workspaceUsage: Record<string, { used: number; reserved: number }>;
        }
      | undefined;
  }

  try {
    return await fn({
      database,
      raw,
      simulator,
      repo,
      repoOptions,
      graph,
      now,
      setTime: (iso) => {
        currentTime = Date.parse(iso);
      },
      createObservation,
      advanceToState,
      advanceToTerminal,
      quotaRecord,
    });
  } finally {
    await database.delete();
  }
}

function assertBucketInvariant(record: {
  allowance: number;
  used: number;
  reserved: number;
}) {
  expect(Number.isInteger(record.used)).toBe(true);
  expect(Number.isInteger(record.reserved)).toBe(true);
  expect(record.used).toBeGreaterThanOrEqual(0);
  expect(record.reserved).toBeGreaterThanOrEqual(0);
  expect(record.used + record.reserved).toBeLessThanOrEqual(record.allowance);
}

describe("FE-06-R2 quota reset integrity", () => {
  it("reproduces and prevents the Codex allowance-one reset/settlement defect", async () => {
    await withEnv(
      async (env) => {
        const refA = await env.createObservation("Light");
        const jobA = await env.repo.createJob(
          { operation: "observation", target: refA },
          mutation(),
        );
        const reserved = await env.repo.getQuota();
        expect(reserved).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 1,
          remaining: 0,
        });

        await expect(env.repo.resetQuota()).rejects.toSatisfy(
          isSimulatedQuotaResetBlockedError,
        );
        const afterRejectedReset = await env.repo.getQuota();
        expect(afterRejectedReset).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 1,
          remaining: 0,
        });
        const recordAfterReject = await env.quotaRecord();
        expect(recordAfterReject).toMatchObject({ allowance: 1, used: 0, reserved: 1 });
        assertBucketInvariant(recordAfterReject!);

        const refB = await env.createObservation("Music");
        const idsBefore = (await env.raw.getAll("idempotency")).length;
        await expect(
          env.repo.createJob({ operation: "observation", target: refB }, mutation()),
        ).rejects.toSatisfy(isSimulatedQuotaExhaustedError);
        expect((await env.raw.getAll("generationJobs")).length).toBe(1);
        expect((await env.raw.getAll("idempotency")).length).toBe(idsBefore);
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === refB.id,
          ),
        ).toHaveLength(0);

        const doneA = await env.advanceToTerminal(jobA.id);
        expect(doneA.job.state).toBe("succeeded");
        const afterDone = await env.repo.getQuota();
        expect(afterDone).toMatchObject({
          allowance: 1,
          used: 1,
          reserved: 0,
          remaining: 0,
          state: "exhausted",
        });
        const recordAfterDone = await env.quotaRecord();
        expect(recordAfterDone).toMatchObject({ allowance: 1, used: 1, reserved: 0 });
        assertBucketInvariant(recordAfterDone!);

        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 0,
          remaining: 1,
          state: "available",
        });

        const jobB = await env.repo.createJob(
          { operation: "observation", target: refB },
          mutation(),
        );
        const doneB = await env.advanceToTerminal(jobB.id);
        expect(doneB.job.state).toBe("succeeded");
        const finalRecord = await env.quotaRecord();
        expect(finalRecord).toMatchObject({ allowance: 1, used: 1, reserved: 0 });
        assertBucketInvariant(finalRecord!);
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === refA.id,
          ),
        ).toHaveLength(1);
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === refB.id,
          ),
        ).toHaveLength(1);
      },
      { quotaAllowance: 1 },
    );
  });

  it("A — resets safely when no reservations exist and repeated resets are idempotent", async () => {
    await withEnv(
      async (env) => {
        const first = await env.repo.resetQuota();
        expect(first).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 0,
          remaining: 2,
          state: "available",
        });
        const second = await env.repo.resetQuota();
        expect(second).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 0,
          remaining: 2,
        });
        const record = await env.quotaRecord();
        assertBucketInvariant(record!);
      },
      { quotaAllowance: 2 },
    );
  });

  it("B — rejects reset while a job holds a reservation without mutating job or bucket", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        const recordBefore = await env.quotaRecord();
        const jobBefore = await env.raw.get("generationJobs", job.id);
        await expect(env.repo.resetQuota()).rejects.toSatisfy(
          isSimulatedQuotaResetBlockedError,
        );
        expect(await env.quotaRecord()).toEqual(recordBefore);
        expect(await env.raw.get("generationJobs", job.id)).toEqual(jobBefore);
        assertBucketInvariant((await env.quotaRecord())!);
      },
      { quotaAllowance: 1 },
    );
  });

  it("C — resets consumed allowance only after successful publication, preserving revisions/jobs", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        await env.advanceToTerminal(job.id);
        const consumed = await env.repo.getQuota();
        expect(consumed).toMatchObject({ used: 1, reserved: 0, remaining: 1 });
        const revisionsBefore = await env.raw.getAll("revisions");
        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 0,
          remaining: 2,
          workspaceUsed: 0,
          workspaceReserved: 0,
        });
        expect(await env.raw.getAll("revisions")).toEqual(revisionsBefore);
        expect(await env.raw.get("generationJobs", job.id)).toMatchObject({
          state: "succeeded",
          quotaState: "consumed",
        });
        assertBucketInvariant((await env.quotaRecord())!);
      },
      { quotaAllowance: 2 },
    );
  });

  it("D — resets safely after cancellation releases its reservation", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        env.simulator.holdBeforePublish();
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        await env.advanceToState(job.id, "publishing");
        await expect(env.repo.resetQuota()).rejects.toSatisfy(
          isSimulatedQuotaResetBlockedError,
        );
        const cancelled = await env.repo.cancelJob(job.id);
        expect(cancelled.state).toBe("cancelled");
        env.simulator.releaseHeldGeneration();
        await env.repo.advanceJob(job.id);
        const afterCancel = await env.repo.getQuota();
        expect(afterCancel).toMatchObject({ used: 0, reserved: 0, remaining: 1 });
        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({ allowance: 1, used: 0, reserved: 0, remaining: 1 });
        expect((await env.raw.get("generationJobs", job.id))?.quotaState).toBe(
          "released",
        );
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === ref.id,
          ),
        ).toHaveLength(0);
        assertBucketInvariant((await env.quotaRecord())!);
      },
      { quotaAllowance: 1 },
    );
  });

  it("E — resets safely after a failure releases its reservation", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        env.simulator.failNext("validation");
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        const failed = await env.advanceToTerminal(job.id);
        expect(failed.job.state).toBe("failed");
        const afterFailure = await env.repo.getQuota();
        expect(afterFailure).toMatchObject({ used: 0, reserved: 0, remaining: 1 });
        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({ allowance: 1, used: 0, reserved: 0, remaining: 1 });
        expect((await env.raw.get("generationJobs", job.id))?.quotaState).toBe(
          "released",
        );
        expect(await env.raw.getAll("generationCache")).toHaveLength(0);
        assertBucketInvariant((await env.quotaRecord())!);
      },
      { quotaAllowance: 1 },
    );
  });

  it("F — serializes reset racing with new generation job creation, never exceeding allowance", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        const outcomes = await Promise.allSettled([
          env.repo.resetQuota(),
          env.repo.createJob({ operation: "observation", target: ref }, mutation()),
        ]);
        const resetOutcome = outcomes[0]!;
        const jobOutcome = outcomes[1]!;
        expect(jobOutcome.status).toBe("fulfilled");
        if (resetOutcome.status === "rejected") {
          expect(isSimulatedQuotaResetBlockedError(resetOutcome.reason)).toBe(true);
        }
        const jobs = await env.raw.getAll("generationJobs");
        expect(jobs).toHaveLength(1);
        expect(jobs[0]).toMatchObject({ state: "queued", quotaState: "reserved" });
        const record = await env.quotaRecord();
        expect(record).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 1,
        });
        assertBucketInvariant(record!);

        // Sequential reset then create is also safe and reserves from the fresh bucket.
        await env.repo.cancelJob(jobs[0]!.id);
        await env.repo.resetQuota();
        const secondRef = await env.createObservation("Music");
        const job2 = await env.repo.createJob(
          { operation: "observation", target: secondRef },
          mutation(),
        );
        expect(job2.state).toBe("queued");
        const finalRecord = await env.quotaRecord();
        expect(finalRecord).toMatchObject({ allowance: 1, used: 0, reserved: 1 });
        assertBucketInvariant(finalRecord!);
      },
      { quotaAllowance: 1 },
    );
  });

  it("G — serializes reset racing with publication settlement with consistent outcomes", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        env.simulator.holdBeforePublish();
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        await env.advanceToState(job.id, "publishing");
        env.simulator.releaseHeldGeneration();
        const outcomes = await Promise.allSettled([
          env.repo.advanceJob(job.id),
          env.repo.resetQuota(),
        ]);
        const publication = outcomes[0]!;
        const resetOutcome = outcomes[1]!;
        expect(publication.status).toBe("fulfilled");
        if (publication.status === "fulfilled") {
          expect(publication.value.state).toBe("succeeded");
        }
        const recordAfter = await env.quotaRecord();
        assertBucketInvariant(recordAfter!);
        expect(recordAfter!.reserved).toBe(0);
        if (resetOutcome.status === "fulfilled") {
          expect(recordAfter).toMatchObject({ used: 0, reserved: 0, allowance: 1 });
        } else {
          expect(isSimulatedQuotaResetBlockedError(resetOutcome.reason)).toBe(true);
          expect(recordAfter).toMatchObject({ used: 1, reserved: 0, allowance: 1 });
        }
        const revisions = (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === ref.id,
        );
        expect(revisions).toHaveLength(1);
        expect((await env.raw.get("generationJobs", job.id))?.state).toBe("succeeded");
        expect(
          (await env.raw.get("observations", ref.id))?.activeRevisionId,
        ).toBe(revisions[0]!.id);
      },
      { quotaAllowance: 1 },
    );
  });

  it("H — serializes reset racing with cancellation without losing reservations", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        env.simulator.holdBeforePublish();
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        await env.advanceToState(job.id, "publishing");
        const outcomes = await Promise.allSettled([
          env.repo.cancelJob(job.id),
          env.repo.resetQuota(),
        ]);
        const cancelOutcome = outcomes[0]!;
        const resetOutcome = outcomes[1]!;
        expect(cancelOutcome.status).toBe("fulfilled");
        if (cancelOutcome.status === "fulfilled") {
          expect(cancelOutcome.value.state).toBe("cancelled");
        }
        if (resetOutcome.status === "rejected") {
          expect(isSimulatedQuotaResetBlockedError(resetOutcome.reason)).toBe(true);
        }
        env.simulator.releaseHeldGeneration();
        await env.repo.advanceJob(job.id);
        const record = await env.quotaRecord();
        expect(record).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 0,
        });
        assertBucketInvariant(record!);
        expect((await env.raw.get("generationJobs", job.id))?.state).toBe("cancelled");
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === ref.id,
          ),
        ).toHaveLength(0);
      },
      { quotaAllowance: 1 },
    );
  });

  it("I — simultaneous reset requests from two tabs are serialized and leave a fresh valid bucket", async () => {
    await withEnv(
      async (env) => {
        const secondTab = new MockGenerationRepository(env.repoOptions);
        const outcomes = await Promise.allSettled([
          env.repo.resetQuota(),
          secondTab.resetQuota(),
        ]);
        expect(outcomes.every((outcome) => outcome.status === "fulfilled")).toBe(
          true,
        );
        const record = await env.quotaRecord();
        expect(record).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 0,
        });
        assertBucketInvariant(record!);

        // With a live reservation, both tabs must reject reset.
        const ref = await env.createObservation("Light");
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        const blocked = await Promise.allSettled([
          env.repo.resetQuota(),
          secondTab.resetQuota(),
        ]);
        for (const outcome of blocked) {
          expect(outcome.status).toBe("rejected");
          if (outcome.status === "rejected") {
            expect(isSimulatedQuotaResetBlockedError(outcome.reason)).toBe(true);
          }
        }
        const recordAfter = await env.quotaRecord();
        expect(recordAfter).toMatchObject({ allowance: 2, used: 0, reserved: 1 });
        assertBucketInvariant(recordAfter!);
        await env.repo.cancelJob(job.id);
      },
      { quotaAllowance: 2 },
    );
  });

  it("J — allows reset while a zero-unit cache-hit job is pending and keeps hit publication free", async () => {
    await withEnv(
      async (env) => {
        const firstRef = await env.createObservation("Light");
        const seedJob = await env.repo.createJob(
          { operation: "observation", target: firstRef },
          mutation(),
        );
        await env.advanceToTerminal(seedJob.id);
        const quotaAfterSeed = await env.repo.getQuota();
        expect(quotaAfterSeed).toMatchObject({ used: 1, reserved: 0, remaining: 1 });

        const hitRef = await env.createObservation("Light");
        env.simulator.holdBeforePublish();
        const hitJob = await env.repo.createJob(
          { operation: "observation", target: hitRef },
          mutation(),
        );
        expect(hitJob.cacheStatus).toBe("hit");
        await env.advanceToState(hitJob.id, "publishing");
        const hitRecord = await env.raw.get("generationJobs", hitJob.id);
        expect(hitRecord).toMatchObject({ quotaUnits: 0, quotaState: "none" });

        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 0,
          remaining: 2,
        });
        env.simulator.releaseHeldGeneration();
        const done = await env.advanceToTerminal(hitJob.id);
        expect(done.job.state).toBe("succeeded");
        const finalQuota = await env.repo.getQuota();
        expect(finalQuota).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 0,
          remaining: 2,
        });
        const record = await env.quotaRecord();
        assertBucketInvariant(record!);
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === hitRef.id,
          ),
        ).toHaveLength(1);
      },
      { quotaAllowance: 2 },
    );
  });

  it("K — allows reset during retry_wait and preserves retry accounting afterward", async () => {
    await withEnv(
      async (env) => {
        const ref = await env.createObservation("Light");
        env.simulator.failNext("transient");
        const job = await env.repo.createJob(
          { operation: "observation", target: ref },
          mutation(),
        );
        const waiting = await env.advanceToState(job.id, "retry_wait");
        expect(waiting.safeErrorCode).toBe("simulated_transient");
        const recordWaiting = await env.quotaRecord();
        expect(recordWaiting).toMatchObject({ allowance: 1, used: 0, reserved: 0 });
        assertBucketInvariant(recordWaiting!);

        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 0,
          remaining: 1,
        });
        const retried = await env.repo.retryJob(job.id);
        expect(retried).toMatchObject({ state: "queued", attempt: 2 });
        const done = await env.advanceToTerminal(job.id);
        expect(done.job.state).toBe("succeeded");
        const recordDone = await env.quotaRecord();
        expect(recordDone).toMatchObject({ allowance: 1, used: 1, reserved: 0 });
        assertBucketInvariant(recordDone!);
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === ref.id,
          ),
        ).toHaveLength(1);
      },
      { quotaAllowance: 1 },
    );
  });

  it("L — UTC rollover preserves an older-period reservation while resetting the current period safely", async () => {
    await withEnv(
      async (env) => {
        const refA = await env.createObservation("Light");
        const jobA = await env.repo.createJob(
          { operation: "observation", target: refA },
          mutation(),
        );
        const oldPeriod = "2026-12-20";
        const recordOld = await env.quotaRecord();
        expect(recordOld).toMatchObject({
          periodKey: oldPeriod,
          allowance: 1,
          used: 0,
          reserved: 1,
        });

        env.setTime("2026-12-21T00:00:05.000Z");
        const newPeriodQuota = await env.repo.getQuota();
        expect(newPeriodQuota).toMatchObject({
          periodKey: "2026-12-21",
          allowance: 1,
          used: 0,
          reserved: 0,
          remaining: 1,
        });
        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({
          periodKey: "2026-12-21",
          allowance: 1,
          used: 0,
          reserved: 0,
          remaining: 1,
        });

        const refB = await env.createObservation("Music");
        const jobB = await env.repo.createJob(
          { operation: "observation", target: refB },
          mutation(),
        );
        await env.advanceToTerminal(jobA.id);
        await env.advanceToTerminal(jobB.id);

        const buckets = await env.raw.getAll("generationQuota");
        const oldBucket = buckets.find((record) => record.periodKey === oldPeriod);
        const newBucket = buckets.find(
          (record) => record.periodKey === "2026-12-21",
        );
        expect(oldBucket).toMatchObject({ allowance: 1, used: 1, reserved: 0 });
        expect(newBucket).toMatchObject({ allowance: 1, used: 1, reserved: 0 });
        assertBucketInvariant(oldBucket!);
        assertBucketInvariant(newBucket!);
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === refA.id,
          ),
        ).toHaveLength(1);
        expect(
          (await env.raw.getAll("revisions")).filter(
            (revision) => revision.entityId === refB.id,
          ),
        ).toHaveLength(1);
      },
      { quotaAllowance: 1 },
    );
  });

  it("M — actor and workspace isolation holds during reset", async () => {
    await withEnv(
      async (env) => {
        const refA = await env.createObservation("Light");
        const jobA = await env.repo.createJob(
          { operation: "observation", target: refA },
          mutation(),
        );
        const otherActorRepo = new MockGenerationRepository({
          ...env.repoOptions,
          workspaceId: demoIds.workspaceB,
          userId: demoIds.userB,
        });
        const otherActorReset = await otherActorRepo.resetQuota();
        expect(otherActorReset).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 0,
          remaining: 1,
        });
        // Actor A's reservation is untouched by actor B's reset.
        const recordA = await env.quotaRecord();
        expect(recordA).toMatchObject({ allowance: 1, used: 0, reserved: 1 });
        assertBucketInvariant(recordA!);
        const otherBuckets = (await env.raw.getAll("generationQuota")).filter(
          (record) => record.userId === demoIds.userB,
        );
        expect(otherBuckets).toHaveLength(1);
        expect(otherBuckets[0]).toMatchObject({ used: 0, reserved: 0 });

        // Same actor from another workspace still sees the actor-period bucket
        // and cannot reset while its reservation exists.
        const sameActorOtherWorkspace = new MockGenerationRepository({
          ...env.repoOptions,
          workspaceId: demoIds.workspaceB,
          userId: demoIds.userA,
        });
        await expect(sameActorOtherWorkspace.resetQuota()).rejects.toSatisfy(
          isSimulatedQuotaResetBlockedError,
        );
        await env.repo.cancelJob(jobA.id);
        const resetViaOtherWorkspace = await sameActorOtherWorkspace.resetQuota();
        expect(resetViaOtherWorkspace).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 0,
          remaining: 1,
        });
        // Actor B bucket still untouched.
        const bucketsAfter = (await env.raw.getAll("generationQuota")).filter(
          (record) => record.userId === demoIds.userB,
        );
        expect(bucketsAfter[0]).toMatchObject({ used: 0, reserved: 0 });
      },
      { quotaAllowance: 1 },
    );
  });

  it("N — reducing configured allowance below outstanding obligations is rejected until reservations resolve", async () => {
    await withEnv(
      async (env) => {
        const refA = await env.createObservation("Light");
        const refB = await env.createObservation("Music");
        const jobA = await env.repo.createJob(
          { operation: "observation", target: refA },
          mutation(),
        );
        const jobB = await env.repo.createJob(
          { operation: "observation", target: refB },
          mutation(),
        );
        expect(await env.repo.getQuota()).toMatchObject({
          allowance: 2,
          used: 0,
          reserved: 2,
          remaining: 0,
        });
        env.simulator.setQuotaAllowance(1);
        await expect(env.repo.resetQuota()).rejects.toSatisfy(
          isSimulatedQuotaResetBlockedError,
        );
        const unchanged = await env.quotaRecord();
        expect(unchanged).toMatchObject({ allowance: 2, used: 0, reserved: 2 });
        assertBucketInvariant(unchanged!);
        // Existing bucket allowance remains authoritative for pending jobs.
        expect((await env.repo.getQuota()).allowance).toBe(2);

        await env.repo.cancelJob(jobA.id);
        await expect(env.repo.resetQuota()).rejects.toSatisfy(
          isSimulatedQuotaResetBlockedError,
        );
        await env.repo.cancelJob(jobB.id);
        const reset = await env.repo.resetQuota();
        expect(reset).toMatchObject({
          allowance: 1,
          used: 0,
          reserved: 0,
          remaining: 1,
        });
        const refC = await env.createObservation("Wave Phenomena");
        await env.repo.createJob(
          { operation: "observation", target: refC },
          mutation(),
        );
        const refD = await env.createObservation("Evolution");
        await expect(
          env.repo.createJob({ operation: "observation", target: refD }, mutation()),
        ).rejects.toSatisfy(isSimulatedQuotaExhaustedError);
        assertBucketInvariant((await env.quotaRecord())!);
      },
      { quotaAllowance: 2 },
    );
  });
});
