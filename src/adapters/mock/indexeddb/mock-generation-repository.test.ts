import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import { richDocFromPlainText } from "@/domain/content";
import type { GenerationJobDTO } from "@/domain/generation";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockSourceRepository } from "@/adapters/mock/indexeddb/mock-source-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { GenerationSimulator } from "@/adapters/mock/generation-simulator";

const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

const musicRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.music,
};
const lightRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.light,
};
const waveRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.wavePhenomena,
};
const fourierRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.fourier,
};
const signalRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.signalProcessing,
};
const evolutionRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.evolution,
};
const selfLightRef: EntityRef = {
  type: "observation",
  id: demoIds.observations.selfLight,
};

async function withEnvironment<T>(
  fn: (env: {
    database: DemoDatabase;
    raw: Awaited<ReturnType<DemoDatabase["open"]>>;
    simulator: GenerationSimulator;
    repo: MockGenerationRepository;
    repoOptions: ConstructorParameters<typeof MockGenerationRepository>[0];
    graph: MockGraphRepository;
    learning: MockLearningRepository;
    research: MockResearchRepository;
    sources: MockSourceRepository;
    advance: (
      jobId: string,
      predicate?: (job: GenerationJobDTO) => boolean,
      maxSteps?: number,
    ) => Promise<GenerationJobDTO>;
    advanceToState: (
      jobId: string,
      state: GenerationJobDTO["state"],
      maxSteps?: number,
    ) => Promise<GenerationJobDTO>;
    runToTerminal: (
      jobId: string,
      maxSteps?: number,
    ) => Promise<{ job: GenerationJobDTO; states: string[] }>;
  }) => Promise<T>,
): Promise<T> {
  const database = new DemoDatabase(
    `symposium-fe06-${crypto.randomUUID()}`,
  );
  const raw = await database.open();
  await initializeDemoData(raw);
  const simulator = new GenerationSimulator();
  let tick = 0;
  const base = Date.parse("2026-12-20T10:00:00.000Z");
  const now = () => new Date(base + ++tick * 1000).toISOString();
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
  };
  const repo = new MockGenerationRepository(repoOptions);
  const graph = new MockGraphRepository(baseOptions);
  const learning = new MockLearningRepository({ ...baseOptions, now });
  const research = new MockResearchRepository({ ...baseOptions, now });
  const sources = new MockSourceRepository(baseOptions);

  async function advance(
    jobId: string,
    predicate: (job: GenerationJobDTO) => boolean = (job) => !isActive(job),
    maxSteps = 15,
  ): Promise<GenerationJobDTO> {
    let job = await repo.getJob(jobId);
    for (let index = 0; index < maxSteps; index += 1) {
      if (predicate(job)) return job;
      job = await repo.advanceJob(jobId);
    }
    return job;
  }
  async function advanceToState(
    jobId: string,
    state: GenerationJobDTO["state"],
  ): Promise<GenerationJobDTO> {
    return advance(jobId, (job) => job.state === state);
  }
  async function runToTerminal(jobId: string) {
    const states: string[] = [];
    let job = await repo.getJob(jobId);
    states.push(job.state);
    for (let index = 0; index < 20 && isActive(job); index += 1) {
      job = await repo.advanceJob(jobId);
      states.push(job.state);
    }
    return { job, states };
  }
  function isActive(job: GenerationJobDTO): boolean {
    return [
      "queued",
      "retrieving",
      "generating",
      "validating",
      "publishing",
      "retry_wait",
    ].includes(job.state);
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
      sources,
      advance,
      advanceToState,
      runToTerminal,
    });
  } finally {
    await database.delete();
  }
}

describe("FE-06 simulated generation repository", () => {
  it("publishes a validated Observation revision atomically and keeps Stage 2 locked until explicit reveal", async () => {
    await withEnvironment(async (env) => {
      const before = await env.graph.getObservation(musicRef.id);
      const job = await env.repo.createJob(
        {
          operation: "observation",
          target: musicRef,
          expectedEntityVersion: before.version,
        },
        mutation(),
      );
      expect(job.state).toBe("queued");
      expect(job.target).toEqual(musicRef);

      const { job: done, states } = await env.runToTerminal(job.id);
      expect(states.slice(0, 5)).toEqual([
        "queued",
        "retrieving",
        "generating",
        "validating",
        "publishing",
      ]);
      expect(done.state).toBe("succeeded");
      expect(done.revisionId).not.toBeNull();
      expect(done.result).toEqual(musicRef);
      expect(done.safeErrorCode).toBeNull();

      const revisions = await env.raw.getAll("revisions");
      const musicRevisions = revisions.filter(
        (revision) =>
          revision.entityType === "observation" &&
          revision.entityId === musicRef.id,
      );
      expect(musicRevisions).toHaveLength(1);
      const revision = musicRevisions[0];
      expect(revision.id).toBe(done.revisionId);
      expect(revision.revisionNo).toBe(1);
      expect(revision.provenance.source).toBe("simulated-demo");
      expect(revision.memberSnapshot).toBeNull();
      expect(revision.stage1?.investigationQuestions.length).toBe(3);
      expect(revision.stage2?.relationshipDetails).toBeUndefined();

      const links = (await env.raw.getAll("sourceLinks")).filter(
        (link) =>
          link.revisionId === revision.id &&
          link.entityType === "observation" &&
          link.entityId === musicRef.id,
      );
      expect(links).toHaveLength(2);
      expect(links.filter((link) => link.visibility === "pre_reveal")).toHaveLength(1);
      expect(links.filter((link) => link.visibility === "post_reveal")).toHaveLength(1);

      const after = await env.graph.getObservation(musicRef.id);
      expect(after.activeRevisionId).toBe(revision.id);
      expect(after.status).toBe("ready");
      expect(after.version).toBe(before.version + 1);
      expect(after.origin).toBe(before.origin);

      const locked = await env.learning.getLearning(musicRef);
      expect(locked.stage1).not.toBeNull();
      expect(locked.stage2.state).toBe("locked");
      expect(JSON.stringify(locked)).not.toContain(
        "The simulated resolution treats musical stability",
      );
      expect(JSON.stringify(locked)).not.toContain(
        "Simulated post-reveal dossier: Music",
      );
      expect(locked.sources).toHaveLength(1);
      expect(locked.sources[0]?.visibility).toBe("pre_reveal");
      expect(locked.sources[0]?.citationKey).toBe("pre");

      const byRevision = await env.learning.getRevisionLearning(
        musicRef,
        revision.id,
      );
      expect(byRevision).toEqual(locked);

      const revealed = await env.learning.reveal(
        musicRef,
        locked.stage2.revisionId!,
      );
      expect(revealed.stage2.state).toBe("revealed");
      if (revealed.stage2.state !== "revealed") throw new Error("not revealed");
      expect(JSON.stringify(revealed.stage2.content)).toContain(
        "The simulated resolution treats musical stability",
      );
      expect(revealed.sources).toHaveLength(2);
      expect(revealed.sources.some((s) => s.visibility === "post_reveal")).toBe(
        true,
      );

      const again = await env.learning.reveal(
        musicRef,
        locked.stage2.revisionId!,
      );
      expect(again.stage2.state).toBe("revealed");
      const reveals = (await env.raw.getAll("reveals")).filter(
        (reveal) =>
          reveal.entityType === "observation" &&
          reveal.entityId === musicRef.id &&
          reveal.revisionId === revision.id,
      );
      expect(reveals).toHaveLength(1);

      const summaries = await env.learning.listRevisions(musicRef);
      expect(summaries).toHaveLength(1);
      expect(summaries[0]).toMatchObject({
        revisionNo: 1,
        stage2State: "revealed",
        memberSnapshot: null,
      });
      expect(summaries[0]?.provenance?.source).toBe("simulated-demo");
    });
  });

  it("enforces generation request validation, archival and accurate unsupported demo states", async () => {
    await withEnvironment(async (env) => {
      const music = await env.graph.getObservation(musicRef.id);
      await expect(
        env.repo.createJob(
          { operation: "enrich_self", target: musicRef },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "unsupported" });
      await expect(
        env.repo.createJob(
          { operation: "observation", target: selfLightRef },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "unsupported" });
      await expect(
        env.repo.createJob(
          { operation: "connection", target: musicRef },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });
      await expect(
        env.repo.createJob(
          { operation: "refresh", target: musicRef },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });
      await expect(
        env.repo.createJob(
          {
            operation: "observation",
            target: musicRef,
            expectedEntityVersion: music.version + 5,
          },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "conflict" });

      const created = await env.graph.createObservation(
        {
          kind: "observation",
          title: "Unsupported Personal Topic",
        },
        mutation(),
      );
      const unsupportedRef: EntityRef = {
        type: "observation",
        id: created.id,
      };
      const job = await env.repo.createJob(
        { operation: "observation", target: unsupportedRef },
        mutation(),
      );
      const { job: failed } = await env.runToTerminal(job.id);
      expect(failed.state).toBe("failed");
      expect(failed.safeErrorCode).toBe("fixture_unavailable");
      expect(failed.retryable).toBe(false);
      expect(failed.revisionId).toBeNull();
      const revisions = (await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === created.id,
      );
      expect(revisions).toHaveLength(0);
      const after = await env.graph.getObservation(created.id);
      expect(after.activeRevisionId).toBeNull();
      expect(after.status).toBe("draft");

      const wave = await env.graph.getObservation(waveRef.id);
      await env.graph.archiveObservation(waveRef.id, {
        expectedVersion: wave.version,
      });
      await expect(
        env.repo.createJob(
          { operation: "observation", target: waveRef },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "validation" });
    });
  });

  it("prevents duplicate active jobs and replays idempotent requests", async () => {
    await withEnvironment(async (env) => {
      const key = `fe06-dup-${crypto.randomUUID()}`;
      const input = { operation: "observation" as const, target: musicRef };
      const first = await env.repo.createJob(input, {
        idempotencyKey: key,
      });
      const replay = await env.repo.createJob(input, {
        idempotencyKey: key,
      });
      expect(replay.id).toBe(first.id);
      const secondKey = await env.repo.createJob(input, mutation());
      expect(secondKey.id).toBe(first.id);
      const jobs = await env.repo.listJobs({ target: musicRef });
      expect(jobs).toHaveLength(1);

      const { job: done } = await env.runToTerminal(first.id);
      expect(done.state).toBe("succeeded");

      const replayAfter = await env.repo.createJob(input, {
        idempotencyKey: key,
      });
      expect(replayAfter.id).toBe(first.id);
      expect(replayAfter.revisionId).toBe(done.revisionId);
      expect(await env.repo.listJobs({ target: musicRef })).toHaveLength(1);
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === musicRef.id,
        ),
      ).toHaveLength(1);

      await expect(
        env.repo.createJob(
          { ...input, expectedEntityVersion: 99 },
          { idempotencyKey: key },
        ),
      ).rejects.toMatchObject({ code: "conflict" });

      const refresh = await env.repo.createJob(
        { operation: "refresh", target: musicRef },
        mutation(),
      );
      expect(refresh.id).not.toBe(first.id);
      const { job: refreshed } = await env.runToTerminal(refresh.id);
      expect(refreshed.state).toBe("succeeded");
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === musicRef.id,
        ),
      ).toHaveLength(2);
    });
  });

  it("rolls back failed publication and validation, then recovers with retry without duplicate revisions", async () => {
    await withEnvironment(async (env) => {
      const beforeEntity = await env.graph.getObservation(musicRef.id);
      const beforeSources = (await env.raw.getAll("sources")).length;
      const beforeLinks = (await env.raw.getAll("sourceLinks")).length;
      const beforeRevisions = (await env.raw.getAll("revisions")).length;

      env.simulator.failNext("publication");
      const job = await env.repo.createJob(
        { operation: "observation", target: musicRef },
        mutation(),
      );
      const { job: failed } = await env.runToTerminal(job.id);
      expect(failed.state).toBe("failed");
      expect(failed.safeErrorCode).toBe("publication_failed");
      expect(failed.retryable).toBe(true);
      expect(failed.revisionId).toBeNull();

      expect((await env.raw.getAll("revisions")).length).toBe(
        beforeRevisions,
      );
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === musicRef.id,
        ),
      ).toHaveLength(0);
      expect((await env.raw.getAll("sources")).length).toBe(beforeSources);
      expect((await env.raw.getAll("sourceLinks")).length).toBe(beforeLinks);
      const entityAfterFailure = await env.graph.getObservation(musicRef.id);
      expect(entityAfterFailure.activeRevisionId).toBe(
        beforeEntity.activeRevisionId,
      );
      expect(entityAfterFailure.version).toBe(beforeEntity.version);
      expect(entityAfterFailure.status).toBe(beforeEntity.status);

      const retried = await env.repo.retryJob(job.id);
      expect(retried.state).toBe("queued");
      expect(retried.attempt).toBe(2);
      const { job: recovered } = await env.runToTerminal(job.id);
      expect(recovered.state).toBe("succeeded");
      expect(recovered.id).toBe(job.id);
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === musicRef.id,
        ),
      ).toHaveLength(1);

      // Validation failure via injected fault.
      env.simulator.failNext("validation");
      const validationJob = await env.repo.createJob(
        { operation: "observation", target: evolutionRef },
        mutation(),
      );
      const { job: validationFailed } = await env.runToTerminal(
        validationJob.id,
      );
      expect(validationFailed.state).toBe("failed");
      expect(validationFailed.safeErrorCode).toBe("invalid_content");
      expect(validationFailed.retryable).toBe(true);
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === evolutionRef.id,
        ),
      ).toHaveLength(0);
      await env.repo.retryJob(validationJob.id);
      const { job: evolutionDone } = await env.runToTerminal(
        validationJob.id,
      );
      expect(evolutionDone.state).toBe("succeeded");
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === evolutionRef.id,
        ),
      ).toHaveLength(1);

      // Malformed fixture validation failure and recovery.
      env.simulator.corruptNextFixture();
      const corruptJob = await env.repo.createJob(
        { operation: "observation", target: signalRef },
        mutation(),
      );
      const { job: corruptFailed } = await env.runToTerminal(corruptJob.id);
      expect(corruptFailed.state).toBe("failed");
      expect(corruptFailed.safeErrorCode).toBe("invalid_content");
      expect(corruptFailed.retryable).toBe(true);
      await env.repo.retryJob(corruptJob.id);
      const { job: signalDone } = await env.runToTerminal(corruptJob.id);
      expect(signalDone.state).toBe("succeeded");
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === signalRef.id,
        ),
      ).toHaveLength(1);
    });
  });

  it("supports retry_wait for transient failures and prevents cancelled jobs from publishing", async () => {
    await withEnvironment(async (env) => {
      env.simulator.failNext("transient");
      const transientJob = await env.repo.createJob(
        { operation: "observation", target: evolutionRef },
        mutation(),
      );
      const waiting = await env.advanceToState(transientJob.id, "retry_wait");
      expect(waiting.state).toBe("retry_wait");
      expect(waiting.safeErrorCode).toBe("simulated_transient");
      expect(waiting.retryable).toBe(true);
      const stillWaiting = await env.repo.advanceJob(transientJob.id);
      expect(stillWaiting.state).toBe("retry_wait");
      await env.repo.retryJob(transientJob.id);
      const { job: recovered } = await env.runToTerminal(transientJob.id);
      expect(recovered.state).toBe("succeeded");

      // Cancel before publication.
      env.simulator.holdBeforePublish();
      const cancelJob = await env.repo.createJob(
        { operation: "observation", target: signalRef },
        mutation(),
      );
      const publishing = await env.advanceToState(cancelJob.id, "publishing");
      expect(publishing.state).toBe("publishing");
      const cancelled = await env.repo.cancelJob(cancelJob.id);
      expect(cancelled.state).toBe("cancelled");
      const cancelledAgain = await env.repo.cancelJob(cancelJob.id);
      expect(cancelledAgain.state).toBe("cancelled");
      env.simulator.releaseHeldGeneration();
      const afterRelease = await env.repo.advanceJob(cancelJob.id);
      expect(afterRelease.state).toBe("cancelled");
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === signalRef.id,
        ),
      ).toHaveLength(0);

      await expect(
        env.repo.cancelJob(recovered.id),
      ).rejects.toMatchObject({ code: "conflict" });
    });
  });

  it("rejects stale Observation updates and Connection membership changes during generation", async () => {
    await withEnvironment(async (env) => {
      // Observation modified while generation is at the publication barrier.
      env.simulator.holdBeforePublish();
      const beforeMusic = await env.graph.getObservation(musicRef.id);
      const obsJob = await env.repo.createJob(
        { operation: "observation", target: musicRef },
        mutation(),
      );
      await env.advanceToState(obsJob.id, "publishing");
      await env.graph.updateObservation(musicRef.id, {
        expectedVersion: beforeMusic.version,
        safeSummary: "Music edited mid-generation",
      });
      env.simulator.releaseHeldGeneration();
      const { job: staleObs } = await env.runToTerminal(obsJob.id);
      expect(staleObs.state).toBe("failed");
      expect(staleObs.safeErrorCode).toBe("stale_entity");
      expect(staleObs.retryable).toBe(false);
      const musicRevisions = (await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === musicRef.id,
      );
      expect(musicRevisions).toHaveLength(0);

      // Connection membership changes mid-generation.
      const connection = await env.graph.createConnection(
        {
          kind: "connection",
          title: "Light, Music and Wave triangle",
          memberIds: [
            demoIds.observations.light,
            demoIds.observations.music,
            demoIds.observations.wavePhenomena,
          ],
        },
        mutation(),
      );
      const connectionRef: EntityRef = {
        type: "connection",
        id: connection.id,
      };
      env.simulator.holdBeforePublish();
      const connJob = await env.repo.createJob(
        {
          operation: "connection",
          target: connectionRef,
          expectedEntityVersion: connection.version,
        },
        mutation(),
      );
      await env.advanceToState(connJob.id, "publishing");
      const updated = await env.graph.updateConnection(connection.id, {
        expectedVersion: connection.version,
        memberIds: [
          demoIds.observations.music,
          demoIds.observations.light,
          demoIds.observations.fourier,
        ],
      });
      env.simulator.releaseHeldGeneration();
      const { job: staleConn } = await env.runToTerminal(connJob.id);
      expect(staleConn.state).toBe("failed");
      expect(staleConn.safeErrorCode).toBe("membership_changed");
      expect(staleConn.retryable).toBe(false);
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === connection.id,
        ),
      ).toHaveLength(0);
      const connAfter = await env.graph.getConnection(connection.id);
      expect(connAfter.activeRevisionId).toBeNull();
      expect(connAfter.status).toBe("draft");
      expect(connAfter.version).toBe(updated.version);

      // Regenerate from the current state after membership changed to a
      // supported relationship set.
      const reset = await env.graph.updateConnection(connection.id, {
        expectedVersion: updated.version,
        memberIds: [
          demoIds.observations.wavePhenomena,
          demoIds.observations.music,
          demoIds.observations.light,
        ],
      });
      const freshJob = await env.repo.createJob(
        {
          operation: "connection",
          target: connectionRef,
          expectedEntityVersion: reset.version,
        },
        mutation(),
      );
      const { job: connDone } = await env.runToTerminal(freshJob.id);
      expect(connDone.state).toBe("succeeded");
      const connRevision = (await env.raw.getAll("revisions")).find(
        (revision) => revision.id === connDone.revisionId,
      );
      expect(connRevision?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.wavePhenomena,
        demoIds.observations.music,
        demoIds.observations.light,
      ]);
      expect(connRevision?.memberSnapshot?.inputVersions).toMatchObject({
        [demoIds.observations.wavePhenomena]: expect.any(Number),
        [demoIds.observations.music]: expect.any(Number),
        [demoIds.observations.light]: expect.any(Number),
      });

      const learning = await env.learning.getLearning(connectionRef);
      expect(learning.stage1).not.toBeNull();
      expect(learning.stage2.state).toBe("locked");
      const summaries = await env.learning.listRevisions(connectionRef);
      expect(summaries[0]?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.wavePhenomena,
        demoIds.observations.music,
        demoIds.observations.light,
      ]);
    });
  });

  it("rejects archived entities during generation without reactivating them", async () => {
    await withEnvironment(async (env) => {
      const connection = await env.graph.createConnection(
        {
          kind: "connection",
          title: "Light and Music",
          memberIds: [demoIds.observations.light, demoIds.observations.music],
        },
        mutation(),
      );
      const ref: EntityRef = { type: "connection", id: connection.id };
      env.simulator.holdBeforePublish();
      const job = await env.repo.createJob(
        { operation: "connection", target: ref },
        mutation(),
      );
      await env.advanceToState(job.id, "publishing");
      await env.graph.archiveConnection(connection.id, {
        expectedVersion: connection.version,
      });
      env.simulator.releaseHeldGeneration();
      const { job: failed } = await env.runToTerminal(job.id);
      expect(failed.state).toBe("failed");
      expect(failed.safeErrorCode).toBe("entity_archived");
      expect(failed.retryable).toBe(false);
      const stored = await env.raw.get("connections", connection.id);
      expect(stored?.status).toBe("archived");
      expect(stored?.activeRevisionId).toBeNull();
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === connection.id,
        ),
      ).toHaveLength(0);
    });
  });

  it("regenerates into a new revision while preserving historical revision, sources, reveal records and personal research", async () => {
    await withEnvironment(async (env) => {
      const personal = await env.research.createEntry(
        {
          entityRef: musicRef,
          type: "hypothesis",
          title: "Personal harmonic hypothesis",
          content: richDocFromPlainText("A personal hypothesis with E = h f"),
        },
        mutation(),
      );
      const personalBefore = JSON.stringify(personal);

      const firstJob = await env.repo.createJob(
        { operation: "observation", target: musicRef },
        mutation(),
      );
      const { job: firstDone } = await env.runToTerminal(firstJob.id);
      const firstRevisionId = firstDone.revisionId!;
      const firstLearning = await env.learning.getLearning(musicRef);
      await env.learning.reveal(
        musicRef,
        firstLearning.stage2.revisionId!,
      );
      const firstRevisionBefore = JSON.stringify(
        (await env.raw.getAll("revisions")).find(
          (revision) => revision.id === firstRevisionId,
        ),
      );
      const firstLinksBefore = JSON.stringify(
        (await env.raw.getAll("sourceLinks")).filter(
          (link) => link.revisionId === firstRevisionId,
        ),
      );
      const firstRevealCount = (await env.raw.getAll("reveals")).filter(
        (reveal) => reveal.revisionId === firstRevisionId,
      ).length;
      expect(firstRevealCount).toBe(1);

      const current = await env.graph.getObservation(musicRef.id);
      const secondJob = await env.repo.createJob(
        {
          operation: "refresh",
          target: musicRef,
          expectedEntityVersion: current.version,
        },
        mutation(),
      );
      const { job: secondDone } = await env.runToTerminal(secondJob.id);
      expect(secondDone.state).toBe("succeeded");
      expect(secondDone.revisionId).not.toBe(firstRevisionId);

      const allMusicRevisions = (await env.raw.getAll("revisions")).filter(
        (revision) => revision.entityId === musicRef.id,
      );
      expect(allMusicRevisions).toHaveLength(2);
      const secondRevision = allMusicRevisions.find(
        (revision) => revision.id === secondDone.revisionId,
      );
      expect(secondRevision?.revisionNo).toBe(2);
      expect(
        JSON.stringify(
          allMusicRevisions.find((revision) => revision.id === firstRevisionId),
        ),
      ).toBe(firstRevisionBefore);
      expect(
        JSON.stringify(
          (await env.raw.getAll("sourceLinks")).filter(
            (link) => link.revisionId === firstRevisionId,
          ),
        ),
      ).toBe(firstLinksBefore);

      const secondLinks = (await env.raw.getAll("sourceLinks")).filter(
        (link) => link.revisionId === secondDone.revisionId,
      );
      expect(secondLinks).toHaveLength(2);
      const firstLinkSourceIds = new Set(
        JSON.parse(firstLinksBefore).map(
          (link: { sourceId: string }) => link.sourceId,
        ),
      );
      for (const link of secondLinks) {
        expect(firstLinkSourceIds.has(link.sourceId)).toBe(false);
      }

      const active = await env.learning.getLearning(musicRef);
      expect(active.revisionId).toBe(secondDone.revisionId);
      expect(active.stage2.state).toBe("locked");
      const historical = await env.learning.getRevisionLearning(
        musicRef,
        firstRevisionId,
      );
      expect(historical.revisionId).toBe(firstRevisionId);
      expect(historical.stage2.state).toBe("revealed");
      const reveals = await env.raw.getAll("reveals");
      expect(
        reveals.filter((reveal) => reveal.revisionId === secondDone.revisionId),
      ).toHaveLength(0);

      await env.learning.reveal(
        musicRef,
        active.stage2.revisionId!,
      );
      const revealsAfter = await env.raw.getAll("reveals");
      expect(
        revealsAfter.filter((r) => r.revisionId === firstRevisionId),
      ).toHaveLength(1);
      expect(
        revealsAfter.filter((r) => r.revisionId === secondDone.revisionId),
      ).toHaveLength(1);

      const summaries = await env.learning.listRevisions(musicRef);
      expect(summaries.map((summary) => summary.revisionNo)).toEqual([2, 1]);
      expect(summaries[0]?.stage2State).toBe("revealed");
      expect(summaries[1]?.stage2State).toBe("revealed");

      const personalEntries = await env.research.listEntries(musicRef);
      expect(
        JSON.stringify(
          personalEntries.find((entry) => entry.id === personal.id),
        ),
      ).toBe(personalBefore);
      expect(personalEntries).toHaveLength(1);
    });
  });

  it("resumes interrupted generation from persisted checkpoints and advances deterministically on polling", async () => {
    await withEnvironment(async (env) => {
      const job = await env.repo.createJob(
        { operation: "observation", target: musicRef },
        mutation(),
      );
      const interrupted = await env.advanceToState(job.id, "generating");
      expect(interrupted.state).toBe("generating");

      const reloaded = new MockGenerationRepository(env.repoOptions);
      const listed = await reloaded.listJobs({ target: musicRef });
      expect(listed).toHaveLength(1);
      expect(listed[0]?.state).toBe("generating");
      const { job: done } = await (async () => {
        let current = await reloaded.getJob(job.id);
        const states = [current.state];
        for (let i = 0; i < 10 && current.state !== "succeeded"; i += 1) {
          current = await reloaded.advanceJob(job.id);
          states.push(current.state);
        }
        return { job: current, states };
      })();
      expect(done.state).toBe("succeeded");
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === musicRef.id,
        ),
      ).toHaveLength(1);

      // Polling driven by elapsed simulated time.
      let currentTime = Date.parse("2026-12-21T10:00:00.000Z");
      const pollClock = () => new Date(currentTime).toISOString();
      const pollingRepo = new MockGenerationRepository({
        ...env.repoOptions,
        now: pollClock,
        phaseDelayMs: 100,
        simulator: new GenerationSimulator(),
      });
      const polled = await pollingRepo.createJob(
        { operation: "refresh", target: musicRef },
        mutation(),
      );
      const observed: string[] = [polled.state];
      for (let i = 0; i < 10 && observed[observed.length - 1] !== "succeeded"; i += 1) {
        currentTime += 250;
        const next = await pollingRepo.getJob(polled.id);
        observed.push(next.state);
      }
      expect(observed).toContain("retrieving");
      expect(observed).toContain("publishing");
      expect(observed[observed.length - 1]).toBe("succeeded");
      expect(
        (await env.raw.getAll("revisions")).filter(
          (revision) => revision.entityId === musicRef.id,
        ),
      ).toHaveLength(2);
    });
  });

  it("isolates generation jobs, reveal state and idempotency by actor and workspace", async () => {
    await withEnvironment(async (env) => {
      const key = `fe06-iso-${crypto.randomUUID()}`;
      const job = await env.repo.createJob(
        { operation: "observation", target: musicRef },
        { idempotencyKey: key },
      );
      const { job: done } = await env.runToTerminal(job.id);
      const locked = await env.learning.getLearning(musicRef);
      const revealed = await env.learning.reveal(
        musicRef,
        locked.stage2.revisionId!,
      );
      expect(revealed.stage2.state).toBe("revealed");

      const otherWorkspace = new MockGenerationRepository({
        ...env.repoOptions,
        workspaceId: demoIds.workspaceB,
        userId: demoIds.userB,
      });
      await expect(otherWorkspace.getJob(job.id)).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(otherWorkspace.cancelJob(job.id)).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(otherWorkspace.retryJob(job.id)).rejects.toMatchObject({
        code: "not_found",
      });
      expect(await otherWorkspace.listJobs()).toHaveLength(0);
      await expect(
        otherWorkspace.createJob(
          { operation: "observation", target: musicRef },
          mutation(),
        ),
      ).rejects.toMatchObject({ code: "not_found" });

      const otherActorId = "33333333-3333-4333-8333-333333333333";
      const otherActor = new MockGenerationRepository({
        ...env.repoOptions,
        userId: otherActorId,
      });
      await expect(otherActor.getJob(job.id)).rejects.toMatchObject({
        code: "not_found",
      });
      expect(await otherActor.listJobs()).toHaveLength(0);

      // Same idempotency key in another workspace/actor scope does not replay
      // the first actor's job.
      const otherActorJob = await otherActor.createJob(
        { operation: "observation", target: evolutionRef },
        { idempotencyKey: key },
      );
      expect(otherActorJob.id).not.toBe(job.id);
      expect(otherActorJob.target).toEqual(evolutionRef);

      // Reveal records are per actor, workspace, entity and revision.
      const learningOtherActor = new MockLearningRepository({
        ...env.repoOptions,
        userId: otherActorId,
      });
      const otherActorLearning =
        await learningOtherActor.getLearning(musicRef);
      expect(otherActorLearning.stage2.state).toBe("locked");
      await learningOtherActor.reveal(
        musicRef,
        otherActorLearning.stage2.revisionId!,
      );
      const otherLearning = await new MockLearningRepository({
        ...env.repoOptions,
        workspaceId: demoIds.workspaceB,
        userId: demoIds.userB,
      });
      await expect(otherLearning.getLearning(musicRef)).rejects.toMatchObject({
        code: "not_found",
      });

      // Cross-entity reveal is rejected.
      await expect(
        env.learning.reveal(evolutionRef, done.revisionId!),
      ).rejects.toMatchObject({ code: "not_found" });
      const evolution = await env.learning.getLearning(evolutionRef);
      expect(evolution.stage2.state).toBe("not_generated");
    });
  });

  it("preserves historical Connection membership snapshots across regeneration", async () => {
    await withEnvironment(async (env) => {
      const connection = await env.graph.createConnection(
        {
          kind: "connection",
          title: "Ordered membership snapshot",
          memberIds: [
            demoIds.observations.light,
            demoIds.observations.music,
            demoIds.observations.wavePhenomena,
          ],
        },
        mutation(),
      );
      const ref: EntityRef = { type: "connection", id: connection.id };
      const firstJob = await env.repo.createJob(
        { operation: "connection", target: ref },
        mutation(),
      );
      const { job: firstDone } = await env.runToTerminal(firstJob.id);
      expect(firstDone.state).toBe("succeeded");
      const firstRevision = (await env.raw.getAll("revisions")).find(
        (revision) => revision.id === firstDone.revisionId,
      );
      expect(firstRevision?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.light,
        demoIds.observations.music,
        demoIds.observations.wavePhenomena,
      ]);

      const current = await env.graph.getConnection(connection.id);
      const reordered = await env.graph.updateConnection(connection.id, {
        expectedVersion: current.version,
        memberIds: [
          demoIds.observations.music,
          demoIds.observations.light,
          demoIds.observations.wavePhenomena,
        ],
      });
      const secondJob = await env.repo.createJob(
        {
          operation: "connection",
          target: ref,
          expectedEntityVersion: reordered.version,
        },
        mutation(),
      );
      const { job: secondDone } = await env.runToTerminal(secondJob.id);
      expect(secondDone.state).toBe("succeeded");
      expect(secondDone.revisionId).not.toBe(firstDone.revisionId);

      const revisions = (await env.raw.getAll("revisions"))
        .filter((revision) => revision.entityId === connection.id)
        .sort((a, b) => a.revisionNo - b.revisionNo);
      expect(revisions).toHaveLength(2);
      expect(revisions[0]?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.light,
        demoIds.observations.music,
        demoIds.observations.wavePhenomena,
      ]);
      expect(revisions[1]?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.music,
        demoIds.observations.light,
        demoIds.observations.wavePhenomena,
      ]);

      const summaries = await env.learning.listRevisions(ref);
      expect(summaries).toHaveLength(2);
      expect(summaries[0]?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.music,
        demoIds.observations.light,
        demoIds.observations.wavePhenomena,
      ]);
      expect(summaries[1]?.memberSnapshot?.memberIds).toEqual([
        demoIds.observations.light,
        demoIds.observations.music,
        demoIds.observations.wavePhenomena,
      ]);
      const currentLearning = await env.learning.getLearning(ref);
      expect(currentLearning.revisionId).toBe(secondDone.revisionId);
      const historical = await env.learning.getRevisionLearning(
        ref,
        firstDone.revisionId!,
      );
      expect(historical.stage2.state).toBe("locked");
    });
  });

  it("keeps generated source visibility revision-scoped and manual source editing separate", async () => {
    await withEnvironment(async (env) => {
      const manual = await env.sources.createManualSource(musicRef, {
        title: "My manual source",
        url: "https://example.com/manual",
        authors: ["Me"],
        publisher: null,
        publishedAt: null,
        retrievedAt: null,
        sourceType: "manual",
        snippet: "Personal note",
        citationKey: "mine",
      });
      const job = await env.repo.createJob(
        { operation: "observation", target: musicRef },
        mutation(),
      );
      const { job: done } = await env.runToTerminal(job.id);
      const revisionId = done.revisionId!;
      const evolutionJob = await env.repo.createJob(
        { operation: "observation", target: evolutionRef },
        mutation(),
      );
      const { job: evolutionDone } = await env.runToTerminal(evolutionJob.id);
      const evolutionRevisionId = evolutionDone.revisionId!;
      const generatedLinksBefore = JSON.stringify(
        (await env.raw.getAll("sourceLinks")).filter(
          (link) => link.revisionId === revisionId,
        ),
      );
      const revisionBefore = JSON.stringify(
        (await env.raw.getAll("revisions")).find((r) => r.id === revisionId),
      );

      const manualList = await env.sources.listManualSources(musicRef);
      expect(manualList).toHaveLength(1);
      expect(manualList[0]?.id).toBe(manual.id);
      await env.sources.updateManualSource(manual.linkKey, {
        title: "My edited manual source",
        url: "https://example.com/manual-edited",
        authors: ["Me"],
        publisher: null,
        publishedAt: null,
        retrievedAt: null,
        sourceType: "manual",
        snippet: "Updated personal note",
        citationKey: "mine",
      });

      expect(
        JSON.stringify(
          (await env.raw.getAll("sourceLinks")).filter(
            (link) => link.revisionId === revisionId,
          ),
        ),
      ).toBe(generatedLinksBefore);
      expect(
        JSON.stringify(
          (await env.raw.getAll("revisions")).find((r) => r.id === revisionId),
        ),
      ).toBe(revisionBefore);
      const locked = await env.learning.getLearning(musicRef);
      expect(
        locked.sources.some(
          (source) =>
            source.id === manual.id &&
            source.title === "My edited manual source",
        ),
      ).toBe(true);
      expect(
        locked.sources
          .filter((source) => source.id !== manual.id)
          .every((source) => source.visibility === "pre_reveal"),
      ).toBe(true);
      expect(
        locked.sources.some(
          (source) => source.title === "Simulated post-reveal dossier: Music",
        ),
      ).toBe(false);

      // A shared workspace source linked post-reveal to one entity and
      // pre-reveal to another follows each entity's revision reveal state.
      const sharedId = crypto.randomUUID();
      await new Promise<void>((resolve, reject) => {
        const tx = env.raw.transaction(["sources", "sourceLinks"], "readwrite");
        tx.objectStore("sources").put({
          id: sharedId,
          workspaceId: demoIds.workspaceA,
          createdBy: demoIds.userA,
          title: "SHARED_POST_REVEAL_SOURCE_CANARY",
          url: "https://example.org/shared",
          authors: ["Demo"],
          publisher: "Demo",
          publishedAt: null,
          retrievedAt: null,
          sourceType: "web",
          snippet: "Shared source visibility check",
        });
        const base = {
          workspaceId: demoIds.workspaceA,
          sourceId: sharedId,
          citationKey: "shared",
        };
        tx.objectStore("sourceLinks").put({
          ...base,
          key: `${sharedId}:music`,
          entityType: "observation",
          entityId: musicRef.id,
          revisionId,
          visibility: "post_reveal",
        });
        tx.objectStore("sourceLinks").put({
          ...base,
          key: `${sharedId}:evolution-pre`,
          entityType: "observation",
          entityId: evolutionRef.id,
          revisionId: evolutionRevisionId,
          visibility: "pre_reveal",
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

      const musicLocked = await env.learning.getLearning(musicRef);
      expect(JSON.stringify(musicLocked)).not.toContain(
        "SHARED_POST_REVEAL_SOURCE_CANARY",
      );
      const musicRevealed = await env.learning.reveal(musicRef, revisionId);
      expect(JSON.stringify(musicRevealed)).toContain(
        "SHARED_POST_REVEAL_SOURCE_CANARY",
      );
      const evolutionLearning = await env.learning.getLearning(evolutionRef);
      expect(JSON.stringify(evolutionLearning)).toContain(
        "SHARED_POST_REVEAL_SOURCE_CANARY",
      );
    });
  });
});
