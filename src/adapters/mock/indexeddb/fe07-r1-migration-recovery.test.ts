import { afterAll, describe, expect, it } from "vitest";
import { deleteDB } from "idb";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockSourceRepository } from "@/adapters/mock/indexeddb/mock-source-repository";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { GenerationSimulator } from "@/adapters/mock/generation-simulator";
import type { ObservationRecord, ClusterRecord } from "@/adapters/mock/indexeddb/schema";
import type { GenerationJobDTO } from "@/domain/generation";
import { richDocFromPlainText } from "@/domain/content";
import type { EntityRef } from "@/domain/contracts";

const databases: DemoDatabase[] = [];

afterAll(async () => {
  for (const database of databases) {
    try {
      await database.close();
    } catch {
      // Already closed.
    }
  }
  const names = new Set(databases.map((database) => database.name));
  for (const name of names) {
    try {
      await deleteDB(name);
    } catch {
      // Best-effort cleanup after a failed assertion.
    }
  }
});

const V6_STORES = [
  "meta",
  "workspaces",
  "observations",
  "connections",
  "connectionMembers",
  "layouts",
  "layoutPositions",
  "revisions",
  "reveals",
  "sources",
  "sourceLinks",
  "researchEntries",
  "idempotency",
  "attachments",
  "generationJobs",
  "generationQuota",
  "generationCache",
] as const;

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x01, 0x02, 0x03, 0xfe, 0xff,
]);

function pngBlob(): Blob {
  return new Blob([PNG_BYTES.slice().buffer as ArrayBuffer], {
    type: "image/png",
  });
}

function normalizeValue(value: unknown): unknown {
  if (value instanceof ArrayBuffer) {
    return { bytes: [...new Uint8Array(value)] };
  }
  if (ArrayBuffer.isView(value)) {
    return {
      bytes: [
        ...new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
      ],
    };
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeValue(item))
      .sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right)),
      );
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([left], [right]) => left.localeCompare(right),
    );
    return Object.fromEntries(
      entries.map(([key, item]) => [key, normalizeValue(item)]),
    );
  }
  return value;
}

async function snapshotStores(
  db: Awaited<ReturnType<DemoDatabase["open"]>>,
): Promise<Record<string, unknown>> {
  const snapshot: Record<string, unknown> = {};
  for (const store of V6_STORES) {
    const rows = await db.getAll(store);
    snapshot[store] = normalizeValue(rows);
  }
  return snapshot;
}

const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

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

async function advanceToTerminal(
  repo: MockGenerationRepository,
  jobId: string,
): Promise<{ job: GenerationJobDTO; states: string[] }> {
  const states: string[] = [];
  let job = await repo.getJob(jobId);
  states.push(job.state);
  for (let attempt = 0; attempt < 20 && isActive(job); attempt += 1) {
    job = await repo.advanceJob(jobId);
    states.push(job.state);
  }
  return { job, states };
}

describe("FE-07-R1 populated v6 -> v8 migration and pending generation recovery", () => {
  it("migrates an actual populated v6 database without data loss and resumes/publishes migrated jobs", async () => {
    const name = `symposium-fe07-r1-recovery-${crypto.randomUUID()}`;
    const legacyDatabase = new DemoDatabase(name, 6);
    databases.push(legacyDatabase);
    const v6 = await legacyDatabase.open();
    expect(v6.version).toBe(6);
    expect(v6.objectStoreNames.contains("clusters")).toBe(false);
    expect(v6.objectStoreNames.contains("suggestions")).toBe(false);

    const simulator = new GenerationSimulator();
    let currentTime = Date.parse("2026-12-21T10:00:00.000Z");
    const now = () => new Date((currentTime += 1000)).toISOString();
    const baseOptions = {
      database: legacyDatabase,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    } as const;
    const graph = new MockGraphRepository({ ...baseOptions, now });
    const learning = new MockLearningRepository({ ...baseOptions, now });
    const research = new MockResearchRepository({ ...baseOptions, now });
    const sources = new MockSourceRepository(baseOptions);
    const attachments = new MockAttachmentRepository({ ...baseOptions, now });
    const generation = new MockGenerationRepository({
      ...baseOptions,
      now,
      simulator,
      phaseDelayMs: 0,
      quotaAllowance: 10,
    });

    // All four knowledge kinds.
    const music = await graph.createObservation(
      {
        kind: "observation",
        title: "Music",
        safeSummary: "Safe Music summary",
        dimension: "arts",
        tags: ["sound", "harmony"],
      },
      mutation(),
    );
    const lightSeed = await graph.createObservation(
      {
        kind: "observation",
        title: "Light",
        safeSummary: "Safe Light summary",
        dimension: "physics",
        tags: ["optics"],
      },
      mutation(),
    );
    const fourier = await graph.createObservation(
      {
        kind: "observation",
        title: "Fourier Analysis",
        safeSummary: "Safe Fourier summary",
        dimension: "mathematics",
        tags: ["waves"],
      },
      mutation(),
    );
    const wave = await graph.createObservation(
      {
        kind: "observation",
        title: "Wave Phenomena",
        safeSummary: "Safe Wave summary",
        dimension: "physics",
        tags: ["optics"],
      },
      mutation(),
    );
    const lightCacheTarget = await graph.createObservation(
      {
        kind: "observation",
        title: "Light",
        safeSummary: "Safe cache target summary",
        dimension: "physics",
        tags: ["optics"],
      },
      mutation(),
    );
    const personalThought = await graph.createObservation(
      {
        kind: "self-observation",
        title: "Private thought",
        safeSummary: "Safe personal summary",
        dimension: "perception",
        tags: ["personal"],
        rawContext: richDocFromPlainText(
          "Exact private thought line one.\n\nPreserve  spaces and E = mc^2.",
        ),
      },
      mutation(),
    );
    const formalConnection = await graph.createConnection(
      {
        kind: "connection",
        title: "Three-member formal bridge",
        safeSummary: "Safe formal bridge summary",
        memberIds: [lightSeed.id, music.id, wave.id],
      },
      mutation(),
    );
    const selfString = await graph.createConnection(
      {
        kind: "self-string",
        title: "Preserved personal bridge",
        safeSummary: "Safe personal bridge summary",
        rationale: "Original personal rationale must remain exact.",
        style: { tone: "strong", weight: 2, dash: "dashed" },
        memberIds: [personalThought.id, lightSeed.id],
      },
      mutation(),
    );

    // Layouts and positions for two views.
    const canvasLayout = await graph.getLayout("canvas");
    await graph.patchLayout("canvas", {
      expectedVersion: canvasLayout.version,
      positions: [
        { observationId: lightSeed.id, x: 111, y: 222, pinned: true },
        { observationId: personalThought.id, x: -45, y: 67 },
      ],
      viewport: { x: 12, y: -34, zoom: 0.8 },
    });
    const sphereLayout = await graph.getLayout("sphere");
    await graph.patchLayout("sphere", {
      expectedVersion: sphereLayout.version,
      positions: [{ observationId: personalThought.id, x: 300, y: 240 }],
      viewport: { x: 4, y: 8, zoom: 1.1 },
    });

    // Personal research + manual source + real attachment bytes.
    const researchEntry = await research.createEntry(
      {
        entityRef: { type: "observation", id: lightSeed.id },
        type: "hypothesis",
        title: "Preserved personal research question",
        content: {
          schemaVersion: 1,
          doc: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: "Exact   whitespace and LaTeX follow.",
                  },
                ],
              },
              {
                type: "blockMath",
                attrs: { latex: "\\int_0^1 x^2\\,dx = \\frac{1}{3}" },
              },
            ],
          },
        },
      },
      mutation(),
    );
    const researchRecordBefore = await v6.get(
      "researchEntries",
      researchEntry.id,
    );
    const manualSource = await sources.createManualSource(
      { type: "observation", id: lightSeed.id },
      {
        title: "Preserved manual source",
        url: "https://example.org/preserved-source",
        authors: ["Preserved Author"],
        publisher: "Demo Press",
        publishedAt: "2026-01-02T00:00:00.000Z",
        retrievedAt: "2026-01-03T00:00:00.000Z",
        sourceType: "web",
        snippet: "Safe preserved manual snippet.",
        citationKey: "manual-preserved",
      },
    );
    const attachmentIntent = await attachments.createUploadIntent({
      entityRef: { type: "observation", id: lightSeed.id },
      filename: "preserved-proof.png",
      mime: "image/png",
      bytes: PNG_BYTES.length,
    });
    const attachment = await attachments.finalizeUpload(
      attachmentIntent.id,
      { type: "observation", id: lightSeed.id },
      pngBlob(),
    );
    expect(attachment.state).toBe("ready");

    // Two completed generations seed revisions, source links, reveal, quota,
    // and cache; leave one paid miss and one zero-unit cache-hit job pending.
    const musicRef: EntityRef = { type: "observation", id: music.id };
    const lightSeedRef: EntityRef = { type: "observation", id: lightSeed.id };
    const fourierRef: EntityRef = { type: "observation", id: fourier.id };
    const cacheTargetRef: EntityRef = {
      type: "observation",
      id: lightCacheTarget.id,
    };

    const musicJob = await generation.createJob(
      { operation: "observation", target: musicRef },
      mutation(),
    );
    const musicDone = await advanceToTerminal(generation, musicJob.id);
    expect(musicDone.job.state).toBe("succeeded");
    expect(musicDone.job.revisionId).toBeTruthy();

    const musicLearning = await learning.getLearning(musicRef);
    expect(musicLearning.stage2.state).toBe("locked");
    const musicRevealed = await learning.reveal(
      musicRef,
      musicLearning.stage2.revisionId!,
    );
    expect(musicRevealed.stage2.state).toBe("revealed");

    const lightSeedJob = await generation.createJob(
      { operation: "observation", target: lightSeedRef },
      mutation(),
    );
    const lightSeedDone = await advanceToTerminal(generation, lightSeedJob.id);
    expect(lightSeedDone.job.state).toBe("succeeded");
    const lightSeedLearning = await learning.getLearning(lightSeedRef);
    expect(lightSeedLearning.stage2.state).toBe("locked");
    const lightSeedRevealed = await learning.reveal(
      lightSeedRef,
      lightSeedLearning.stage2.revisionId!,
    );
    expect(lightSeedRevealed.stage2.state).toBe("revealed");

    const cacheHitKey = crypto.randomUUID();
    const paidPendingKey = crypto.randomUUID();
    const cacheHitJob = await generation.createJob(
      { operation: "observation", target: cacheTargetRef },
      { idempotencyKey: cacheHitKey },
    );
    expect(cacheHitJob.state).toBe("queued");
    expect(cacheHitJob.cacheStatus).toBe("hit");
    const paidPendingJob = await generation.createJob(
      { operation: "observation", target: fourierRef },
      { idempotencyKey: paidPendingKey },
    );
    expect(paidPendingJob.state).toBe("queued");
    expect(paidPendingJob.cacheStatus).toBe("miss");

    const paidPendingRecordBefore = await v6.get(
      "generationJobs",
      paidPendingJob.id,
    );
    const cacheHitRecordBefore = await v6.get(
      "generationJobs",
      cacheHitJob.id,
    );
    expect(paidPendingRecordBefore).toMatchObject({
      state: "queued",
      quotaUnits: 1,
      quotaState: "reserved",
      cacheStatus: "miss",
    });
    expect(paidPendingRecordBefore?.quotaPeriodKey).toBeTruthy();
    expect(cacheHitRecordBefore).toMatchObject({
      state: "queued",
      quotaUnits: 0,
      quotaState: "none",
      quotaPeriodKey: null,
      cacheStatus: "hit",
    });

    const quotaBeforeMigration = await generation.getQuota();
    expect(quotaBeforeMigration).toMatchObject({
      used: 2,
      reserved: 1,
      remaining: 7,
    });
    const musicRevisionIdBefore = musicDone.job.revisionId!;
    const lightSeedRevisionIdBefore = lightSeedDone.job.revisionId!;
    const storageBefore = await snapshotStores(v6);
    expect((storageBefore.revisions as unknown[]).length).toBeGreaterThanOrEqual(2);
    expect((storageBefore.reveals as unknown[]).length).toBe(2);
    expect((storageBefore.researchEntries as unknown[]).length).toBe(1);
    expect((storageBefore.idempotency as unknown[]).length).toBeGreaterThan(0);
    expect((storageBefore.generationCache as unknown[]).length).toBeGreaterThan(0);

    await legacyDatabase.close();

    // Actual additive migration to the final FE-07-R1 schema (v8).
    const upgradedDatabase = new DemoDatabase(name);
    databases.push(upgradedDatabase);
    const v8 = await upgradedDatabase.open();
    expect(v8.version).toBe(9);
    expect(v8.objectStoreNames.contains("clusters")).toBe(true);
    expect(v8.objectStoreNames.contains("clusterMembers")).toBe(true);
    expect(v8.objectStoreNames.contains("suggestions")).toBe(true);
    const obsTx = v8.transaction("observations", "readonly");
    expect(
      obsTx.store.indexNames.contains("by-workspace-status-updated"),
    ).toBe(true);
    expect(
      obsTx.store.indexNames.contains("by-workspace-status-kind-updated"),
    ).toBe(true);
    await obsTx.done;
    const connTx = v8.transaction("connections", "readonly");
    expect(
      connTx.store.indexNames.contains("by-workspace-status-updated"),
    ).toBe(true);
    await connTx.done;

    // Every populated v1-v6 store is byte-for-byte equivalent after migration.
    const storageAfter = await snapshotStores(v8);
    expect(storageAfter).toEqual(storageBefore);
    const attachmentRecordAfter = await v8.get("attachments", attachment.id);
    expect(attachmentRecordAfter?.state).toBe("ready");
    expect(new Uint8Array(attachmentRecordAfter?.data as ArrayBuffer)).toEqual(
      PNG_BYTES,
    );

    // Resume migrated jobs through the supported generation repository.
    const postMigrationOptions = {
      database: upgradedDatabase,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
    } as const;
    const graphV8 = new MockGraphRepository({ ...postMigrationOptions, now });
    const learningV8 = new MockLearningRepository({
      ...postMigrationOptions,
      now,
    });
    const generationV8 = new MockGenerationRepository({
      ...postMigrationOptions,
      now,
      simulator: new GenerationSimulator(),
      phaseDelayMs: 60_000,
      quotaAllowance: 10,
    });

    const quotaAfterMigration = await generationV8.getQuota();
    expect(quotaAfterMigration.used).toBe(quotaBeforeMigration.used);
    expect(quotaAfterMigration.reserved).toBe(quotaBeforeMigration.reserved);

    // Resume the paid quota-reserving job.
    const paidJobReloaded = await generationV8.getJob(paidPendingJob.id);
    expect(paidJobReloaded).toMatchObject({
      id: paidPendingJob.id,
      state: "queued",
      target: fourierRef,
      cacheStatus: "miss",
    });
    expect(paidJobReloaded.createdAt).toBe(paidPendingJob.createdAt);
    const paidRun = await advanceToTerminal(generationV8, paidPendingJob.id);
    expect(paidRun.job.id).toBe(paidPendingJob.id);
    expect(paidRun.job.state).toBe("succeeded");
    expect(paidRun.states.length).toBeGreaterThanOrEqual(5);
    const paidRevisionId = paidRun.job.revisionId!;
    expect(paidRevisionId).toBeTruthy();

    const paidJobRecordAfter = await v8.get(
      "generationJobs",
      paidPendingJob.id,
    );
    expect(paidJobRecordAfter).toMatchObject({
      id: paidPendingJob.id,
      state: "succeeded",
      quotaUnits: 1,
      quotaState: "consumed",
      quotaPeriodKey: paidPendingRecordBefore?.quotaPeriodKey,
      result: { type: "observation", id: fourier.id },
    });
    expect(paidJobRecordAfter?.revisionId).toBe(paidRevisionId);
    expect(paidJobRecordAfter?.createdAt).toBe(paidPendingJob.createdAt);

    const fourierAfter = await graphV8.getObservation(fourier.id);
    expect(fourierAfter.activeRevisionId).toBe(paidRevisionId);
    expect(fourierAfter.status).toBe("ready");
    expect(fourierAfter.version).toBe(fourier.version + 1);

    const allRevisions = await v8.getAll("revisions");
    const fourierRevisions = allRevisions.filter(
      (revision) => revision.entityId === fourier.id,
    );
    expect(fourierRevisions).toHaveLength(1);
    expect(fourierRevisions[0]?.id).toBe(paidRevisionId);
    const paidLinks = (await v8.getAll("sourceLinks")).filter(
      (link) =>
        link.revisionId === paidRevisionId &&
        link.entityType === "observation" &&
        link.entityId === fourier.id,
    );
    expect(paidLinks.length).toBeGreaterThan(0);
    const allSourceIds = new Set(
      (await v8.getAll("sources")).map((source) => source.id),
    );
    expect(
      paidLinks.every((link) => allSourceIds.has(link.sourceId)),
    ).toBe(true);

    const quotaAfterPaid = await generationV8.getQuota();
    expect(quotaAfterPaid).toMatchObject({
      allowance: 10,
      used: quotaBeforeMigration.used + 1,
      reserved: 0,
    });
    const quotaRecord = await v8.get(
      "generationQuota",
      `${demoIds.userA}:${paidJobRecordAfter?.quotaPeriodKey}`,
    );
    expect(quotaRecord?.workspaceUsage[demoIds.workspaceA]).toEqual({
      used: quotaBeforeMigration.used + 1,
      reserved: 0,
    });
    const unresolvedReservations = (await v8.getAll("generationJobs")).filter(
      (job) => job.quotaState === "reserved",
    );
    expect(unresolvedReservations).toHaveLength(0);

    // No automatic Stage 2 reveal; explicit reveal is scoped exactly.
    const lockedFourier = await learningV8.getLearning(fourierRef);
    expect(lockedFourier.revisionId).toBe(paidRevisionId);
    expect(lockedFourier.stage2.state).toBe("locked");
    expect(
      (await v8.getAll("reveals")).some(
        (reveal) =>
          reveal.entityId === fourier.id &&
          reveal.revisionId === paidRevisionId,
      ),
    ).toBe(false);
    const revealedFourier = await learningV8.reveal(
      fourierRef,
      paidRevisionId,
    );
    expect(revealedFourier.stage2.state).toBe("revealed");
    const fourierReveals = (await v8.getAll("reveals")).filter(
      (reveal) =>
        reveal.entityId === fourier.id && reveal.revisionId === paidRevisionId,
    );
    expect(fourierReveals).toHaveLength(1);
    expect(fourierReveals[0]).toMatchObject({
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userA,
      entityType: "observation",
      entityId: fourier.id,
      revisionId: paidRevisionId,
    });

    // Repeat advancement/reload and idempotent replay publish nothing extra.
    const repeatedAdvance = await generationV8.advanceJob(paidPendingJob.id);
    expect(repeatedAdvance.state).toBe("succeeded");
    expect(repeatedAdvance.revisionId).toBe(paidRevisionId);
    const reloadedGeneration = new MockGenerationRepository({
      ...postMigrationOptions,
      now,
      simulator: new GenerationSimulator(),
      phaseDelayMs: 60_000,
      quotaAllowance: 10,
    });
    const replayJob = await reloadedGeneration.createJob(
      { operation: "observation", target: fourierRef },
      { idempotencyKey: paidPendingKey },
    );
    expect(replayJob.id).toBe(paidPendingJob.id);
    expect(replayJob.revisionId).toBe(paidRevisionId);
    expect(
      (await v8.getAll("revisions")).filter(
        (revision) => revision.entityId === fourier.id,
      ),
    ).toHaveLength(1);
    expect((await reloadedGeneration.getQuota()).used).toBe(
      quotaAfterPaid.used,
    );

    // Resume the migrated zero-unit cache-hit job.
    const hitReloaded = await generationV8.getJob(cacheHitJob.id);
    expect(hitReloaded).toMatchObject({
      id: cacheHitJob.id,
      state: "queued",
      cacheStatus: "hit",
      target: cacheTargetRef,
    });
    const quotaBeforeHit = await generationV8.getQuota();
    const hitRun = await advanceToTerminal(generationV8, cacheHitJob.id);
    expect(hitRun.job.id).toBe(cacheHitJob.id);
    expect(hitRun.job.state).toBe("succeeded");
    expect(hitRun.states).toContain("validating");
    expect(hitRun.states).not.toContain("retrieving");
    const hitRevisionId = hitRun.job.revisionId!;
    expect(hitRevisionId).toBeTruthy();
    const hitJobRecordAfter = await v8.get("generationJobs", cacheHitJob.id);
    expect(hitJobRecordAfter).toMatchObject({
      id: cacheHitJob.id,
      state: "succeeded",
      quotaUnits: 0,
      quotaState: "none",
      quotaPeriodKey: null,
      cacheStatus: "hit",
    });
    const quotaAfterHit = await generationV8.getQuota();
    expect(quotaAfterHit.used).toBe(quotaBeforeHit.used);
    expect(quotaAfterHit.reserved).toBe(quotaBeforeHit.reserved);
    expect(quotaAfterHit.remaining).toBe(quotaBeforeHit.remaining);

    const cacheTargetAfter = await graphV8.getObservation(lightCacheTarget.id);
    expect(cacheTargetAfter.activeRevisionId).toBe(hitRevisionId);
    expect(cacheTargetAfter.status).toBe("ready");
    expect(cacheTargetAfter.version).toBe(lightCacheTarget.version + 1);
    expect(
      (await v8.getAll("revisions")).filter(
        (revision) => revision.entityId === lightCacheTarget.id,
      ),
    ).toHaveLength(1);
    const hitLinks = (await v8.getAll("sourceLinks")).filter(
      (link) =>
        link.revisionId === hitRevisionId &&
        link.entityType === "observation" &&
        link.entityId === lightCacheTarget.id,
    );
    expect(hitLinks.length).toBeGreaterThan(0);
    const sourceIdsAfterHit = new Set(
      (await v8.getAll("sources")).map((source) => source.id),
    );
    expect(hitLinks.every((link) => sourceIdsAfterHit.has(link.sourceId))).toBe(
      true,
    );
    const lockedHit = await learningV8.getLearning(cacheTargetRef);
    expect(lockedHit.revisionId).toBe(hitRevisionId);
    expect(lockedHit.stage2.state).toBe("locked");
    expect(
      (await v8.getAll("reveals")).some(
        (reveal) =>
          reveal.entityId === lightCacheTarget.id &&
          reveal.revisionId === hitRevisionId,
      ),
    ).toBe(false);
    // Revealing the seeded Light revision did not authorize the cache-hit one.
    expect(
      (await v8.getAll("reveals")).filter(
        (reveal) =>
          reveal.entityId === lightSeed.id &&
          reveal.revisionId === lightSeedRevisionIdBefore,
      ),
    ).toHaveLength(1);
    expect(
      (await v8.getAll("reveals")).filter(
        (reveal) => reveal.revisionId === hitRevisionId,
      ),
    ).toHaveLength(0);

    // Original research, personal context, manual source and attachment bytes
    // remain exact after both migrated jobs publish.
    const researchAfter = await v8.get("researchEntries", researchEntry.id);
    expect(researchAfter).toEqual(researchRecordBefore);
    const mathNode = researchAfter?.content?.doc.content?.[1];
    expect(mathNode?.attrs?.latex).toBe(
      "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
    );
    const sourceLinksAfter = await v8.getAll("sourceLinks");
    expect(
      sourceLinksAfter.some(
        (link) =>
          link.sourceId === manualSource.id &&
          link.entityId === lightSeed.id &&
          link.revisionId === null,
      ),
    ).toBe(true);
    const personalAfter = await graphV8.getObservation(personalThought.id);
    expect(personalAfter.kind).toBe("self-observation");
    if (
      personalAfter.kind !== "self-observation" ||
      personalThought.kind !== "self-observation"
    ) {
      throw new Error("Expected self-observations.");
    }
    expect(personalAfter.rawContext).toEqual(personalThought.rawContext);
    expect(JSON.stringify(personalAfter.rawContext)).toContain(
      "Exact private thought line one.",
    );
    expect(JSON.stringify(personalAfter.rawContext)).toContain("E = mc^2");
    const selfStringAfter = await graphV8.getConnection(selfString.id);
    expect(selfStringAfter).toMatchObject({
      kind: "self-string",
      rationale: "Original personal rationale must remain exact.",
      style: { tone: "strong", weight: 2, dash: "dashed" },
      memberIds: [personalThought.id, lightSeed.id],
    });
    const formalConnectionAfter = await graphV8.getConnection(
      formalConnection.id,
    );
    expect(formalConnectionAfter.memberIds).toEqual([
      lightSeed.id,
      music.id,
      wave.id,
    ]);
    const attachmentAfterJobs = await v8.get("attachments", attachment.id);
    expect(new Uint8Array(attachmentAfterJobs?.data as ArrayBuffer)).toEqual(
      PNG_BYTES,
    );
    // Original music reveal/revision remain intact after resume.
    expect(
      (await v8.getAll("reveals")).some(
        (reveal) =>
          reveal.entityId === music.id &&
          reveal.revisionId === musicRevisionIdBefore,
      ),
    ).toBe(true);
    expect(
      (await v8.getAll("revisions")).some(
        (revision) => revision.id === musicRevisionIdBefore,
      ),
    ).toBe(true);
  });

  it("preserves populated v7 cluster/suggestion data when upgrading v7 -> v8", async () => {
    const name = `symposium-fe07-r1-v7-v8-${crypto.randomUUID()}`;
    const v7Database = new DemoDatabase(name, 7);
    databases.push(v7Database);
    const v7 = await v7Database.open();
    expect(v7.version).toBe(7);
    expect(v7.objectStoreNames.contains("clusters")).toBe(true);
    expect(v7.objectStoreNames.contains("suggestions")).toBe(true);

    const observation: ObservationRecord = {
      id: demoIds.observations.light,
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      kind: "observation",
      origin: "manual",
      title: "V7 Light",
      safeSummary: "V7 safe summary",
      dimension: "physics",
      tags: ["optics"],
      status: "ready",
      activeRevisionId: null,
      version: 1,
      createdAt: "2026-12-20T09:00:00.000Z",
      updatedAt: "2026-12-20T09:00:00.000Z",
    };
    const cluster: ClusterRecord = {
      id: "70000000-0000-4000-8000-000000000001",
      workspaceId: demoIds.workspaceA,
      createdBy: demoIds.userA,
      name: "Preserved v7 cluster",
      style: { tone: "normal" },
      version: 1,
      createdAt: "2026-12-20T09:00:00.000Z",
      updatedAt: "2026-12-20T09:00:00.000Z",
    };
    const clusterMember = {
      key: `${cluster.id}:${observation.id}`,
      workspaceId: demoIds.workspaceA,
      clusterId: cluster.id,
      observationId: observation.id,
      isPrimary: true,
    };
    await v7.put("observations", observation);
    await v7.put("clusters", cluster);
    await v7.put("clusterMembers", clusterMember);
    const before = {
      observations: normalizeValue(await v7.getAll("observations")),
      clusters: normalizeValue(await v7.getAll("clusters")),
      clusterMembers: normalizeValue(await v7.getAll("clusterMembers")),
    };
    await v7Database.close();

    const upgradedDatabase = new DemoDatabase(name);
    databases.push(upgradedDatabase);
    const v8 = await upgradedDatabase.open();
    expect(v8.version).toBe(9);
    expect(normalizeValue(await v8.getAll("observations"))).toEqual(
      before.observations,
    );
    expect(normalizeValue(await v8.getAll("clusters"))).toEqual(
      before.clusters,
    );
    expect(normalizeValue(await v8.getAll("clusterMembers"))).toEqual(
      before.clusterMembers,
    );
    expect(
      await v8.get("clusters", "70000000-0000-4000-8000-000000000001"),
    ).toEqual(cluster);
  });
});
