import { afterEach, describe, expect, it, vi } from "vitest";
import type { IDBPDatabase } from "idb";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { parseRichDoc } from "@/domain/content";
import type { Stage1, Stage2 } from "@/domain/research";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { DemoRuntime } from "@/adapters/mock/demo-runtime";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import {
  ADMIN_ACCOUNT,
  initializeAccountData,
} from "@/adapters/mock/indexeddb/account-seed";
import { MockAccountRepository } from "@/adapters/mock/indexeddb/mock-account-repository";
import { MockAdminRepository } from "@/adapters/mock/indexeddb/mock-admin-repository";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockSourceRepository } from "@/adapters/mock/indexeddb/mock-source-repository";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { MockClusterRepository } from "@/adapters/mock/indexeddb/mock-cluster-repository";
import { MockSuggestionRepository } from "@/adapters/mock/indexeddb/mock-suggestion-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import {
  MockActivityRepository,
  MockCollectionRepository,
} from "@/adapters/mock/indexeddb/mock-collection-repository";
import { MockAttachmentService } from "@/adapters/mock/indexeddb/mock-workspace-attachment-service";
import { GenerationSimulator } from "@/adapters/mock/generation-simulator";
import { revealKey } from "@/adapters/mock/indexeddb/research-projection";
import { accountKey } from "@/adapters/mock/indexeddb/account-meta";
import type {
  DemoDB,
  RevealRecord,
  RevisionRecord,
  SourceLinkRecord,
  SourceRecord,
} from "@/adapters/mock/indexeddb/schema";
import type { EntityRef } from "@/domain/contracts";

const A = {
  userId: demoIds.userA,
  workspaceId: demoIds.workspaceA,
} as const;
const B = {
  userId: demoIds.userB,
  workspaceId: demoIds.workspaceB,
} as const;
const OTHER_USER_ID = "44444444-4444-4444-8444-444444444444";
const T = "2026-12-24T08:00:00.000Z";
const LIGHT_REF: EntityRef = { type: "observation", id: demoIds.observations.light };
const MUSIC_REF: EntityRef = { type: "observation", id: demoIds.observations.music };
const FOURIER_REF: EntityRef = { type: "observation", id: demoIds.observations.fourier };
const WAVE_CONN_REF: EntityRef = {
  type: "connection",
  id: demoIds.relationships.waveFourier,
};
const LIGHT_CONN_REF: EntityRef = {
  type: "connection",
  id: demoIds.relationships.lightMusic,
};

const FIXTURE = {
  histLockedRevision: "50000000-0000-4000-8000-000000000010",
  histRevealedRevision: "50000000-0000-4000-8000-000000000011",
  regenFourierRevision: "50000000-0000-4000-8000-000000000012",
  connLockedRevision: "50000000-0000-4000-8000-000000000013",
  connRevealedRevision: "50000000-0000-4000-8000-000000000014",
  sources: {
    histLocked: "60000000-0000-4000-8000-000000000010",
    histRevealed: "60000000-0000-4000-8000-000000000011",
    regenLocked: "60000000-0000-4000-8000-000000000012",
    connLocked: "60000000-0000-4000-8000-000000000013",
    connRevealed: "60000000-0000-4000-8000-000000000014",
    mixed: "60000000-0000-4000-8000-000000000015",
    malformedVisibility: "60000000-0000-4000-8000-000000000016",
    manualPre: "60000000-0000-4000-8000-000000000017",
    manualPost: "60000000-0000-4000-8000-000000000018",
    malformedRecord: "60000000-0000-4000-8000-000000000019",
    missingRevision: "60000000-0000-4000-8000-000000000020",
    missingEntity: "60000000-0000-4000-8000-000000000021",
  },
} as const;

const CANARY = {
  stage2Seed: STAGE2_CANARY,
  sourceSeedTitle: "POST_REVEAL_SOURCE_CANARY: hidden spectral appendix",
  sourceSeedUrl: "https://example.org/synthetic/light-revealed",
  sourceSeedSnippet: "This source must not appear in a locked response.",
  histLockedStage2: "R1_CANARY_HIST_LOCKED_STAGE2_TEXT",
  histRevealedStage2: "R1_CANARY_HIST_REVEALED_STAGE2_TEXT",
  regenLockedStage2: "R1_CANARY_REGEN_LOCKED_STAGE2_TEXT",
  connLockedStage2: "R1_CANARY_CONN_LOCKED_STAGE2_TEXT",
  connRevealedStage2: "R1_CANARY_CONN_REVEALED_STAGE2_TEXT",
  histLockedSource: sourceCanaries("R1_CANARY_HIST_LOCKED_SOURCE"),
  histRevealedSource: sourceCanaries("R1_CANARY_HIST_REVEALED_SOURCE"),
  regenLockedSource: sourceCanaries("R1_CANARY_REGEN_LOCKED_SOURCE"),
  connLockedSource: sourceCanaries("R1_CANARY_CONN_LOCKED_SOURCE"),
  connRevealedSource: sourceCanaries("R1_CANARY_CONN_REVEALED_SOURCE"),
  malformedVisibilitySource: sourceCanaries("R1_CANARY_MALFORMED_VISIBILITY_SOURCE"),
  manualPostSource: sourceCanaries("R1_CANARY_MANUAL_POST_SOURCE"),
  malformedRecordSource: sourceCanaries("R1_CANARY_MALFORMED_RECORD_SOURCE"),
  missingRevisionSource: sourceCanaries("R1_CANARY_MISSING_REVISION_SOURCE"),
  missingEntitySource: sourceCanaries("R1_CANARY_MISSING_ENTITY_SOURCE"),
  positiveStage1Locked: "R1_AUTHORIZED_STAGE1_HISTORY_TEXT",
  mixedSourceTitle: "R1_AUTHORIZED_MIXED_SOURCE_TITLE",
  manualPreTitle: "R1_AUTHORIZED_MANUAL_PRE_TITLE",
} as const;

function sourceCanaries(prefix: string) {
  return {
    title: `${prefix}_TITLE`,
    url: `https://example.org/r1/${prefix.toLowerCase()}`,
    snippet: `${prefix}_SNIPPET`,
    publisher: `${prefix}_PUBLISHER`,
    author: `${prefix}_AUTHOR`,
  };
}

function allLockedCanaries(): string[] {
  return [
    CANARY.stage2Seed,
    CANARY.sourceSeedTitle,
    CANARY.sourceSeedUrl,
    CANARY.sourceSeedSnippet,
    CANARY.histLockedStage2,
    CANARY.regenLockedStage2,
    CANARY.connLockedStage2,
    ...Object.values(CANARY.histLockedSource),
    ...Object.values(CANARY.regenLockedSource),
    ...Object.values(CANARY.connLockedSource),
    ...Object.values(CANARY.malformedVisibilitySource),
    ...Object.values(CANARY.manualPostSource),
    ...Object.values(CANARY.malformedRecordSource),
    ...Object.values(CANARY.missingRevisionSource),
    ...Object.values(CANARY.missingEntitySource),
  ];
}

function blocks(text: string) {
  return {
    schemaVersion: 1 as const,
    blocks: [{ type: "paragraph" as const, inlines: [{ type: "text" as const, text }] }],
  };
}

function stage1(text: string, sourceIds: string[] = []): Stage1 {
  return {
    schemaVersion: 1,
    originators: [],
    historicalPeriod: null,
    originalContext: blocks(text),
    significance: blocks("Safe significance"),
    bottleneck: blocks("Safe bottleneck"),
    problemStatement: blocks("Safe problem"),
    investigationQuestions: [blocks("Safe question")],
    sourceIds,
  };
}

function stage2(canaryText: string, sourceIds: string[] = []): Stage2 {
  return {
    schemaVersion: 1,
    coreSolution: blocks(canaryText),
    mechanism: blocks("Safe mechanism"),
    timeline: [],
    originalBreakthrough: null,
    intermediateWorkarounds: [],
    modernDevelopments: [],
    limitations: [],
    crossDimensionalFraming: [],
    claims: [],
    sourceIds,
  };
}

function sourceRecord(
  id: string,
  canary: { title: string; url: string; snippet: string; publisher: string; author: string },
  workspaceId: string = A.workspaceId,
  createdBy: string = A.userId,
): SourceRecord {
  return {
    id,
    workspaceId,
    createdBy,
    title: canary.title,
    url: canary.url,
    authors: [canary.author],
    publisher: canary.publisher,
    publishedAt: T,
    retrievedAt: T,
    sourceType: "web",
    snippet: canary.snippet,
  };
}

function linkRecord(
  sourceId: string,
  ref: EntityRef,
  revisionId: string | null,
  visibility: "pre_reveal" | "post_reveal",
  citationKey = "ref",
): SourceLinkRecord {
  return {
    key: `${sourceId}:${ref.type}:${ref.id}:${revisionId ?? "manual"}:${visibility}`,
    workspaceId: A.workspaceId,
    sourceId,
    entityType: ref.type,
    entityId: ref.id,
    revisionId,
    citationKey,
    visibility,
  };
}

function revisionRecord(
  id: string,
  ref: EntityRef,
  revisionNo: number,
  stage1Value: Stage1,
  stage2Value: Stage2,
): RevisionRecord {
  return {
    id,
    workspaceId: A.workspaceId,
    entityType: ref.type,
    entityId: ref.id,
    revisionNo,
    stage1: stage1Value,
    stage2: stage2Value,
    schemaVersion: 1,
    provenance: { source: "synthetic-demo", promptVersion: "r1" },
    createdBy: A.userId,
    createdAt: T,
  };
}

function revealRecord(
  userId: string,
  ref: EntityRef,
  revisionId: string,
): RevealRecord {
  return {
    key: revealKey(A.workspaceId, userId, ref, revisionId),
    workspaceId: A.workspaceId,
    userId,
    entityType: ref.type,
    entityId: ref.id,
    revisionId,
    revealedAt: T,
  };
}

function richDoc(text: string) {
  return parseRichDoc({
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    },
  });
}

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52,
]);

const databases: DemoDatabase[] = [];

async function setupDb(): Promise<{
  database: DemoDatabase;
  db: IDBPDatabase<DemoDB>;
}> {
  const database = new DemoDatabase(`r1-security-${crypto.randomUUID()}`);
  databases.push(database);
  const db = await database.open();
  await initializeDemoData(db);
  await initializeAccountData(db);
  return { database, db };
}

async function seedSpoilerFixtures(db: IDBPDatabase<DemoDB>): Promise<void> {
  // Other actor permitted in workspace A for independent reveal tests.
  await db.put("meta", {
    key: accountKey(OTHER_USER_ID),
    value: {
      userId: OTHER_USER_ID,
      email: "other@symposium.test",
      username: "other.researcher",
      displayName: "Other Researcher",
      workspaceId: A.workspaceId,
      workspaceName: "Avery's private workspace",
      platformRole: "user",
      status: "active",
      version: 1,
      createdAt: T,
      updatedAt: T,
    },
  });

  await db.put(
    "revisions",
    revisionRecord(
      FIXTURE.histLockedRevision,
      LIGHT_REF,
      2,
      stage1(CANARY.positiveStage1Locked, [demoIds.sources.wavePrimer]),
      stage2(CANARY.histLockedStage2, [FIXTURE.sources.histLocked]),
    ),
  );
  await db.put(
    "revisions",
    revisionRecord(
      FIXTURE.histRevealedRevision,
      LIGHT_REF,
      3,
      stage1("R1_AUTHORIZED_STAGE1_HISTORY_REVEALED"),
      stage2(CANARY.histRevealedStage2, [FIXTURE.sources.histRevealed]),
    ),
  );
  await db.put(
    "revisions",
    revisionRecord(
      FIXTURE.regenFourierRevision,
      FOURIER_REF,
      2,
      stage1("R1_AUTHORIZED_STAGE1_REGEN"),
      stage2(CANARY.regenLockedStage2, [FIXTURE.sources.regenLocked]),
    ),
  );
  await db.put(
    "revisions",
    revisionRecord(
      FIXTURE.connLockedRevision,
      LIGHT_CONN_REF,
      1,
      stage1("R1_AUTHORIZED_STAGE1_CONN"),
      stage2(CANARY.connLockedStage2, [FIXTURE.sources.connLocked]),
    ),
  );
  await db.put(
    "revisions",
    revisionRecord(
      FIXTURE.connRevealedRevision,
      WAVE_CONN_REF,
      1,
      stage1("R1_AUTHORIZED_STAGE1_CONN_REVEALED"),
      stage2(CANARY.connRevealedStage2, [FIXTURE.sources.connRevealed]),
    ),
  );

  const sources: [string, ReturnType<typeof sourceCanaries>][] = [
    [FIXTURE.sources.histLocked, CANARY.histLockedSource],
    [FIXTURE.sources.histRevealed, CANARY.histRevealedSource],
    [FIXTURE.sources.regenLocked, CANARY.regenLockedSource],
    [FIXTURE.sources.connLocked, CANARY.connLockedSource],
    [FIXTURE.sources.connRevealed, CANARY.connRevealedSource],
    [FIXTURE.sources.malformedVisibility, CANARY.malformedVisibilitySource],
    [FIXTURE.sources.manualPost, CANARY.manualPostSource],
    [FIXTURE.sources.malformedRecord, CANARY.malformedRecordSource],
    [FIXTURE.sources.missingRevision, CANARY.missingRevisionSource],
    [FIXTURE.sources.missingEntity, CANARY.missingEntitySource],
  ];
  for (const [id, canary] of sources) {
    await db.put("sources", sourceRecord(id, canary));
  }
  await db.put("sources", {
    ...sourceRecord(FIXTURE.sources.mixed, {
      title: CANARY.mixedSourceTitle,
      url: "https://example.org/r1/authorized-mixed",
      snippet: "Authorized pre-reveal mixed source",
      publisher: "R1 Pub",
      author: "R1 Author",
    }),
  });
  await db.put("sources", {
    ...sourceRecord(FIXTURE.sources.manualPre, {
      title: CANARY.manualPreTitle,
      url: "https://example.org/r1/authorized-manual-pre",
      snippet: "Authorized manual pre-reveal source",
      publisher: "R1 Pub",
      author: "R1 Author",
    }),
  });
  // Malformed source record: invalid URL/metadata type; must fail closed.
  await db.put("sources", {
    id: FIXTURE.sources.malformedRecord,
    workspaceId: A.workspaceId,
    createdBy: A.userId,
    title: CANARY.malformedRecordSource.title,
    url: 42,
    authors: [CANARY.malformedRecordSource.author],
    publisher: CANARY.malformedRecordSource.publisher,
    publishedAt: T,
    retrievedAt: T,
    sourceType: "web",
    snippet: CANARY.malformedRecordSource.snippet,
  } as never);

  const links: SourceLinkRecord[] = [
    linkRecord(FIXTURE.sources.histLocked, LIGHT_REF, FIXTURE.histLockedRevision, "post_reveal"),
    linkRecord(FIXTURE.sources.histRevealed, LIGHT_REF, FIXTURE.histRevealedRevision, "post_reveal"),
    linkRecord(FIXTURE.sources.regenLocked, FOURIER_REF, FIXTURE.regenFourierRevision, "post_reveal"),
    linkRecord(FIXTURE.sources.connLocked, LIGHT_CONN_REF, FIXTURE.connLockedRevision, "post_reveal"),
    linkRecord(FIXTURE.sources.connRevealed, WAVE_CONN_REF, FIXTURE.connRevealedRevision, "post_reveal"),
    // Mixed source: same source authorized via pre_reveal link on Fourier,
    // unauthorized post_reveal link on locked historical Light revision.
    linkRecord(FIXTURE.sources.mixed, FOURIER_REF, demoIds.revisionFourier, "pre_reveal", "mixed-pre"),
    linkRecord(FIXTURE.sources.mixed, LIGHT_REF, FIXTURE.histLockedRevision, "post_reveal", "mixed-post"),
    // Manual sources: pre_reveal authorized, unscoped post_reveal fails closed.
    linkRecord(FIXTURE.sources.manualPre, LIGHT_REF, null, "pre_reveal", "manual-pre"),
    linkRecord(FIXTURE.sources.manualPost, LIGHT_REF, null, "post_reveal", "manual-post"),
    // Malformed visibility on a revealed revision must still fail closed.
    {
      ...linkRecord(FIXTURE.sources.malformedVisibility, FOURIER_REF, demoIds.revisionFourier, "post_reveal"),
      visibility: "mystery_visibility",
    } as never,
    linkRecord(FIXTURE.sources.missingRevision, LIGHT_REF, "50000000-0000-4000-8000-000000000099", "pre_reveal"),
    linkRecord(FIXTURE.sources.missingEntity, { type: "observation", id: "10000000-0000-4000-8000-000000000099" }, demoIds.revisionLight, "pre_reveal"),
    linkRecord(FIXTURE.sources.malformedRecord, LIGHT_REF, demoIds.revisionLight, "pre_reveal"),
    // Missing source record reference.
    linkRecord("60000000-0000-4000-8000-000000000099", LIGHT_REF, demoIds.revisionLight, "pre_reveal"),
  ];
  for (const link of links) {
    await db.put("sourceLinks", link);
  }

  // Revealed revisions for Avery (independent per-revision state).
  await db.put("reveals", revealRecord(A.userId, LIGHT_REF, FIXTURE.histRevealedRevision));
  await db.put("reveals", revealRecord(A.userId, WAVE_CONN_REF, FIXTURE.connRevealedRevision));
  // Other actor's reveal for Light must not authorize Avery and vice versa.
  await db.put("reveals", revealRecord(OTHER_USER_ID, LIGHT_REF, demoIds.revisionLight));
  // Malformed reveal record placed at Light's exact key for Avery: wrong
  // entityType must not count as revealed for Avery.
  await db.put("reveals", {
    ...revealRecord(A.userId, LIGHT_REF, demoIds.revisionLight),
    entityType: "connection",
  } as never);
}

async function deleteAllDatabases(): Promise<void> {
  for (const database of databases.splice(0)) {
    try {
      await database.delete();
    } catch {
      // Ignore cleanup failures for unique test databases.
    }
  }
}

function accountRepo(
  database: DemoDatabase,
  actor: { userId: string; workspaceId: string } = A,
  extra: Partial<ConstructorParameters<typeof MockAccountRepository>[0]> = {},
) {
  return new MockAccountRepository({
    database,
    userId: actor.userId,
    workspaceId: actor.workspaceId,
    ...extra,
  });
}

function learningRepo(
  database: DemoDatabase,
  actor: { userId: string; workspaceId: string } = A,
) {
  return new MockLearningRepository({
    database,
    workspaceId: actor.workspaceId,
    userId: actor.userId,
  });
}

async function expectForbidden(promise: Promise<unknown>, label: string) {
  await expect(promise, label).rejects.toMatchObject({ code: "forbidden" });
}

describe("FE-10/FE-11 R1 — P1 Defect A: authorized export projection", () => {
  afterEach(async () => {
    await deleteAllDatabases();
  });

  it("blocks all locked Stage 2 text, source titles/URLs/metadata, historical/regenerated/connection canaries across export and learning while preserving authorized positives", async () => {
    const { database, db } = await setupDb();
    await seedSpoilerFixtures(db);

    const account = accountRepo(database);
    const preview = await account.getExportPreview();
    const serialized = JSON.stringify(preview);
    for (const canary of allLockedCanaries()) {
      expect(serialized, `locked canary leaked: ${canary}`).not.toContain(canary);
    }
    expect(serialized).not.toContain("R1_CANARY_HIST_REVEALED_STAGE2_TEXT".replace("HIST_REVEALED", "HIST_LOCKED"));

    const data = preview.data as {
      revisions: {
        id: string;
        stage1: unknown;
        stage2: unknown;
        stage2Included: boolean;
      }[];
      sources: { id: string; title: string; url: string | null; workspaceId?: unknown; createdBy?: unknown }[];
      sourceLinks: {
        sourceId: string;
        entityType: string;
        entityId: string;
        revisionId: string | null;
        visibility: string;
      }[];
      reveals: { revisionId: string; userId?: unknown }[];
      researchEntries: unknown[];
    };

    // Positive controls: permitted Stage 1, revealed Stage 2, pre-reveal
    // sources and appropriately revealed post-reveal sources remain available.
    const previewText = JSON.stringify(data);
    expect(previewText).toContain(CANARY.positiveStage1Locked);
    expect(previewText).toContain(CANARY.histRevealedStage2);
    expect(previewText).toContain(CANARY.connRevealedStage2);
    expect(previewText).toContain(CANARY.mixedSourceTitle);
    expect(previewText).toContain(CANARY.manualPreTitle);
    expect(previewText).toContain("Waves: a synthetic primer");
    expect(previewText).toContain("Fourier and the analysis of heat");
    expect(previewText).toContain("Post-reveal source: spectral decomposition");
    expect(previewText).toContain(CANARY.histRevealedSource.title);
    expect(previewText).toContain(CANARY.connRevealedSource.title);

    const revisionById = new Map(data.revisions.map((item) => [item.id, item]));
    expect(revisionById.get(demoIds.revisionLight)).toMatchObject({
      stage2: null,
      stage2Included: false,
    });
    expect(revisionById.get(FIXTURE.histLockedRevision)).toMatchObject({
      stage2: null,
      stage2Included: false,
    });
    expect(revisionById.get(FIXTURE.regenFourierRevision)).toMatchObject({
      stage2: null,
      stage2Included: false,
    });
    expect(revisionById.get(FIXTURE.connLockedRevision)).toMatchObject({
      stage2: null,
      stage2Included: false,
    });
    expect(revisionById.get(demoIds.revisionFourier)?.stage2Included).toBe(true);
    expect(revisionById.get(FIXTURE.histRevealedRevision)?.stage2Included).toBe(true);
    expect(revisionById.get(FIXTURE.connRevealedRevision)?.stage2Included).toBe(true);

    // Source set contains only authorized sources; no workspaceId/createdBy
    // internal fields are exported.
    const sourceIds = data.sources.map((item) => item.id).sort();
    expect(sourceIds).toEqual(
      [
        demoIds.sources.wavePrimer,
        demoIds.sources.fourerHistory,
        demoIds.sources.fourierRevealed,
        FIXTURE.sources.histRevealed,
        FIXTURE.sources.connRevealed,
        FIXTURE.sources.mixed,
        FIXTURE.sources.manualPre,
      ].sort(),
    );
    for (const source of data.sources) {
      expect(source).not.toHaveProperty("workspaceId");
      expect(source).not.toHaveProperty("createdBy");
    }
    const exportedSourcesText = JSON.stringify(data.sources);
    for (const canary of allLockedCanaries()) {
      expect(exportedSourcesText).not.toContain(canary);
    }

    // Source links are individually authorized: post-reveal links only for
    // effectively revealed revisions, pre-reveal/manual links preserved.
    const linkSignatures = data.sourceLinks
      .map((link) => `${link.sourceId}|${link.entityType}:${link.entityId}|${link.revisionId ?? "manual"}|${link.visibility}`)
      .sort();
    expect(linkSignatures).toEqual(
      [
        `${demoIds.sources.wavePrimer}|observation:${LIGHT_REF.id}|${demoIds.revisionLight}|pre_reveal`,
        `${demoIds.sources.fourerHistory}|observation:${FOURIER_REF.id}|${demoIds.revisionFourier}|pre_reveal`,
        `${demoIds.sources.fourierRevealed}|observation:${FOURIER_REF.id}|${demoIds.revisionFourier}|post_reveal`,
        `${FIXTURE.sources.histRevealed}|observation:${LIGHT_REF.id}|${FIXTURE.histRevealedRevision}|post_reveal`,
        `${FIXTURE.sources.connRevealed}|connection:${WAVE_CONN_REF.id}|${FIXTURE.connRevealedRevision}|post_reveal`,
        `${FIXTURE.sources.mixed}|observation:${FOURIER_REF.id}|${demoIds.revisionFourier}|pre_reveal`,
        `${FIXTURE.sources.manualPre}|observation:${LIGHT_REF.id}|manual|pre_reveal`,
      ].sort(),
    );
    expect(
      data.sourceLinks.some((link) => link.sourceId === FIXTURE.sources.mixed && link.revisionId === FIXTURE.histLockedRevision),
    ).toBe(false);
    expect(data.reveals.map((item) => item.revisionId).sort()).toEqual(
      [demoIds.revisionFourier, FIXTURE.histRevealedRevision, FIXTURE.connRevealedRevision].sort(),
    );
    for (const reveal of data.reveals) {
      expect(reveal).not.toHaveProperty("userId");
    }

    // Existing authorized learning projection agrees with export.
    const learning = learningRepo(database);
    const lightLearning = await learning.getLearning(LIGHT_REF);
    expect(lightLearning.stage2.state).toBe("locked");
    const lightLearningText = JSON.stringify(lightLearning);
    for (const canary of [CANARY.stage2Seed, CANARY.histLockedStage2, ...Object.values(CANARY.histLockedSource), ...Object.values(CANARY.malformedVisibilitySource)]) {
      expect(lightLearningText).not.toContain(canary);
    }
    expect(lightLearning.sources.map((s) => s.id)).toContain(demoIds.sources.wavePrimer);
    expect(lightLearning.sources.map((s) => s.id)).not.toContain(demoIds.sources.lightRevealed);
    expect(lightLearning.sources.map((s) => s.id)).not.toContain(FIXTURE.sources.manualPost);

    const histRevealedLearning = await learning.getRevisionLearning(LIGHT_REF, FIXTURE.histRevealedRevision);
    expect(histRevealedLearning.stage2.state).toBe("revealed");
    expect(JSON.stringify(histRevealedLearning)).toContain(CANARY.histRevealedStage2);
    expect(histRevealedLearning.sources.map((s) => s.id)).toContain(FIXTURE.sources.histRevealed);

    for (const [ref, revisionId, canaryList] of [
      [LIGHT_REF, FIXTURE.histLockedRevision, [CANARY.histLockedStage2, ...Object.values(CANARY.histLockedSource)]],
      [FOURIER_REF, FIXTURE.regenFourierRevision, [CANARY.regenLockedStage2, ...Object.values(CANARY.regenLockedSource)]],
      [LIGHT_CONN_REF, FIXTURE.connLockedRevision, [CANARY.connLockedStage2, ...Object.values(CANARY.connLockedSource)]],
    ] as const) {
      const revisionLearning = await learning.getRevisionLearning(ref, revisionId);
      expect(revisionLearning.stage2.state).toBe("locked");
      for (const canary of canaryList) {
        expect(JSON.stringify(revisionLearning)).not.toContain(canary);
      }
    }
    const connRevealedLearning = await learning.getRevisionLearning(WAVE_CONN_REF, FIXTURE.connRevealedRevision);
    expect(connRevealedLearning.stage2.state).toBe("revealed");
    expect(JSON.stringify(connRevealedLearning)).toContain(CANARY.connRevealedStage2);
    expect(connRevealedLearning.sources.map((s) => s.id)).toContain(FIXTURE.sources.connRevealed);

    // Another actor in the same workspace has independent reveal state.
    const otherAccount = accountRepo(database, {
      userId: OTHER_USER_ID,
      workspaceId: A.workspaceId,
    });
    const otherPreview = await otherAccount.getExportPreview();
    const otherText = JSON.stringify(otherPreview);
    // Other user revealed Light: positive control authorized for them.
    expect(otherText).toContain(CANARY.stage2Seed);
    expect(otherText).toContain(CANARY.sourceSeedTitle);
    // But not Avery's Fourier/historical/connection reveals.
    expect(otherText).not.toContain("Post-reveal source: spectral decomposition");
    expect(otherText).not.toContain(CANARY.histRevealedStage2);
    expect(otherText).not.toContain(CANARY.connRevealedStage2);
    expect(otherText).not.toContain(CANARY.histLockedStage2);
    expect(otherText).not.toContain(CANARY.histLockedSource.title);
    const otherData = otherPreview.data as { revisions: { id: string; stage2: unknown; stage2Included: boolean }[] };
    expect(otherData.revisions.find((r) => r.id === demoIds.revisionFourier)).toMatchObject({
      stage2: null,
      stage2Included: false,
    });

    // Cross-workspace: Rowan's export contains none of Avery's protected data.
    const rowanAccount = accountRepo(database, B);
    const rowanPreview = await rowanAccount.getExportPreview();
    const rowanText = JSON.stringify(rowanPreview);
    for (const canary of allLockedCanaries()) {
      expect(rowanText).not.toContain(canary);
    }
    expect(rowanText).not.toContain("Waves: a synthetic primer");
    expect(rowanText).not.toContain(CANARY.histRevealedStage2);
    expect(rowanPreview.counts.observations).toBe(0);
    expect(rowanPreview.counts.revisions).toBe(0);
    // Direct cross-workspace export attempt is denied.
    await expectForbidden(
      accountRepo(database, { userId: A.userId, workspaceId: B.workspaceId }).getExportPreview(),
      "cross-workspace export",
    );
  });

  it("applies the revealed-Stage-2 export preference consistently to content, sources, links and reveal metadata", async () => {
    const { database, db } = await setupDb();
    await seedSpoilerFixtures(db);
    const account = accountRepo(database);

    const opened = await account.getExportPreview();
    expect(JSON.stringify(opened)).toContain("Post-reveal source: spectral decomposition");
    expect((await account.getSettings()).preferences.privacy.includeRevealedStageTwoInExport).toBe(true);
    const settings = await account.getSettings();
    await account.updateSettings({
      expectedVersion: settings.version,
      preferences: {
        ...settings.preferences,
        privacy: {
          ...settings.preferences.privacy,
          includeRevealedStageTwoInExport: false,
        },
      },
    });

    const closed = await account.getExportPreview();
    const closedText = JSON.stringify(closed);
    for (const canary of allLockedCanaries()) {
      expect(closedText).not.toContain(canary);
    }
    // Revealed content and all post-reveal sources/links are omitted.
    expect(closedText).not.toContain("Post-reveal source: spectral decomposition");
    expect(closedText).not.toContain(CANARY.histRevealedStage2);
    expect(closedText).not.toContain(CANARY.connRevealedStage2);
    expect(closedText).not.toContain(CANARY.histRevealedSource.title);
    expect(closedText).not.toContain(CANARY.connRevealedSource.title);
    // Positive controls: pre-reveal/manual Stage 1 content remains.
    expect(closedText).toContain(CANARY.positiveStage1Locked);
    expect(closedText).toContain(CANARY.mixedSourceTitle);
    expect(closedText).toContain(CANARY.manualPreTitle);
    expect(closedText).toContain("Waves: a synthetic primer");
    expect(closedText).toContain("Fourier and the analysis of heat");

    const closedData = closed.data as {
      revisions: { stage2: unknown; stage2Included: boolean }[];
      sourceLinks: { visibility: string }[];
      reveals: unknown[];
      sources: { id: string }[];
    };
    expect(closedData.revisions.every((r) => r.stage2 === null && !r.stage2Included)).toBe(true);
    expect(closedData.sourceLinks.every((link) => link.visibility === "pre_reveal")).toBe(true);
    expect(closedData.reveals).toEqual([]);
    expect(closed.counts.revealedRevisions).toBe(0);
    expect(closedData.sources.map((s) => s.id)).not.toContain(FIXTURE.sources.histRevealed);
    expect(closedData.sources.map((s) => s.id)).not.toContain(FIXTURE.sources.connRevealed);

    // Re-enabling the preference restores only actually revealed content.
    const settingsAgain = await account.getSettings();
    await account.updateSettings({
      expectedVersion: settingsAgain.version,
      preferences: {
        ...settingsAgain.preferences,
        privacy: {
          ...settingsAgain.preferences.privacy,
          includeRevealedStageTwoInExport: true,
        },
      },
    });
    const reopened = await account.getExportPreview();
    expect(JSON.stringify(reopened)).toContain("Post-reveal source: spectral decomposition");
    expect(JSON.stringify(reopened)).not.toContain(CANARY.stage2Seed);
    expect(JSON.stringify(reopened)).toContain(CANARY.histRevealedStage2);
  });

  it("keeps export authorization snapshot-consistent when reveal state changes during export", async () => {
    const { database } = await setupDb();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reached: () => void = () => undefined;
    const snapshotReached = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const account = accountRepo(database, A, {
      beforeExportSnapshotWait: async () => {
        reached();
        await gate;
      },
    });
    const learning = learningRepo(database);
    const exportPromise = account.getExportPreview();
    await snapshotReached;
    // Start a reveal while the export snapshot is paused. Do not await before
    // releasing: IDB may hold the reveal write behind the export transaction.
    const revealPromise = learning.reveal(LIGHT_REF, demoIds.revisionLight);
    release();
    const snapshotPreview = await exportPromise;
    await revealPromise;
    // Snapshot was taken before the reveal: still locked/not leaked.
    const snapshotText = JSON.stringify(snapshotPreview);
    expect(snapshotText).not.toContain(STAGE2_CANARY);
    expect(snapshotText).not.toContain("POST_REVEAL_SOURCE_CANARY");
    const data = snapshotPreview.data as { revisions: { id: string; stage2: unknown }[]; sources: { id: string }[] };
    expect(data.revisions.find((r) => r.id === demoIds.revisionLight)?.stage2).toBeNull();
    expect(data.sources.map((s) => s.id)).not.toContain(demoIds.sources.lightRevealed);

    // A fresh export after the reveal commits includes authorized revealed data.
    const freshPreview = await account.getExportPreview();
    const freshText = JSON.stringify(freshPreview);
    expect(freshText).toContain(STAGE2_CANARY);
    expect(freshText).toContain(CANARY.sourceSeedTitle);
    const freshData = freshPreview.data as { sources: { id: string }[]; revisions: { id: string; stage2: unknown }[] };
    expect(freshData.sources.map((s) => s.id)).toContain(demoIds.sources.lightRevealed);
    expect(freshData.revisions.find((r) => r.id === demoIds.revisionLight)?.stage2).not.toBeNull();
  });
});

describe("FE-10/FE-11 R1 — P1 Defect B: authoritative active-account authorization", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await deleteAllDatabases();
  });

  it("reproduces the original disabled-account bypass and blocks every protected repository family after admin disablement while leaving persisted data unchanged", async () => {
    const { database, db } = await setupDb();
    const admin = new MockAdminRepository({
      database,
      actorId: ADMIN_ACCOUNT.userId,
      now: () => T,
    });

    const graph = new MockGraphRepository({ database, ...A, now: () => T });
    const learning = learningRepo(database);
    const research = new MockResearchRepository({ database, ...A, now: () => T });
    const sources = new MockSourceRepository({ database, ...A });
    const attachments = new MockAttachmentRepository({ database, ...A, now: () => T });
    const generation = new MockGenerationRepository({
      database,
      ...A,
      now: () => T,
      simulator: new GenerationSimulator(),
      phaseDelayMs: 0,
    });
    const clusters = new MockClusterRepository({ database, ...A, now: () => T });
    const suggestions = new MockSuggestionRepository({ database, ...A, now: () => T });
    const notes = new MockNotesRepository({ database, ...A, now: () => T });
    const checklists = new MockChecklistRepository({ database, ...A, now: () => T });
    const collections = new MockCollectionRepository({ database, ...A, now: () => T });
    const activity = new MockActivityRepository({ database, ...A });
    const workspaceAttachments = new MockAttachmentService({ database, ...A, now: () => T });
    const account = accountRepo(database);

    // ---- Positive controls before disablement (valid authorized operations) ----
    const lightBefore = await graph.getObservation(demoIds.observations.light);
    const createdObservation = await graph.createObservation(
      { kind: "observation", title: "R1 active observation" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const createdSelfObservation = await graph.createObservation(
      {
        kind: "self-observation",
        title: "Sunset prism light r1",
        safeSummary:
          "Amber light through wet glass made me think about optics and physics.",
        dimension: "physics",
        tags: ["optics", "perception"],
        rawContext: richDoc("R1 active reflection"),
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const createdConnection = await graph.createConnection(
      {
        kind: "connection",
        title: "R1 active connection",
        memberIds: [createdObservation.id, demoIds.observations.light],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const layoutBefore = await graph.getLayout("canvas");
    expect((await learning.getLearning(LIGHT_REF)).stage2.state).toBe("locked");
    expect((await learning.listRevisions(LIGHT_REF)).length).toBeGreaterThan(0);

    const researchEntry = await research.createEntry(
      {
        entityRef: LIGHT_REF,
        type: "investigation",
        title: "R1 research entry",
        content: richDoc("R1 research body"),
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const manualSource = await sources.createManualSource(LIGHT_REF, {
      title: "R1 manual source",
      url: "https://example.org/r1/manual-active",
      authors: ["R1 Author"],
      publisher: "R1 Press",
      publishedAt: T,
      retrievedAt: T,
      sourceType: "web",
      snippet: "R1 manual snippet",
      citationKey: "r1-manual",
    });
    const attachmentIntent = await attachments.createUploadIntent({
      entityRef: LIGHT_REF,
      filename: "r1.png",
      mime: "image/png",
      bytes: PNG_BYTES.length,
    });
    const attachment = await attachments.finalizeUpload(
      attachmentIntent.id,
      LIGHT_REF,
      new Blob([PNG_BYTES], { type: "image/png" }),
    );
    const genJob = await generation.createJob(
      { operation: "observation", target: MUSIC_REF },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(await generation.listJobs({ target: MUSIC_REF })).toHaveLength(1);
    expect((await generation.getQuota()).remaining).toBeGreaterThanOrEqual(0);
    const cluster = await clusters.createCluster(
      {
        name: "R1 active cluster",
        members: [
          { observationId: demoIds.observations.selfLight, isPrimary: true },
          { observationId: demoIds.observations.light, isPrimary: false },
        ],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const generatedSuggestions = await suggestions.generateSuggestions(
      { sourceObservationId: createdSelfObservation.id, limit: 5 },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(generatedSuggestions.length).toBeGreaterThan(0);
    const note = await notes.create(
      { title: "R1 note", content: richDoc("R1 note body") },
      { idempotencyKey: crypto.randomUUID() },
    );
    const checklist = await checklists.create(
      { title: "R1 checklist" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const checklistItem = await checklists.createItem(
      checklist.id,
      { title: "R1 checklist item" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const collection = await collections.create(
      { name: "R1 collection" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await activity.list({ limit: 5 })).items.length).toBeGreaterThan(0);
    const workspaceParent = { type: "observation" as const, id: LIGHT_REF.id };
    const uploadTicket = await workspaceAttachments.createUploadTicket({
      parent: workspaceParent,
      filename: "r1-workspace.png",
      mime: "image/png",
      bytes: PNG_BYTES.length,
    });
    await workspaceAttachments.upload?.(
      uploadTicket,
      new Blob([PNG_BYTES], { type: "image/png" }),
    );
    const finalizedWorkspaceAttachment = await workspaceAttachments.finalize(
      uploadTicket.attachment.id,
    );
    expect(finalizedWorkspaceAttachment.state).toBe("ready");
    const profileBefore = await account.getProfile();
    expect(profileBefore.displayName).toBe("Avery Chen");
    const configuredCredential = await account.setCredential({
      provider: "groq",
      apiKey: "r1-active-synthetic-key-0001",
    });
    expect(configuredCredential.configured).toBe(true);
    const exportBefore = await account.getExportPreview();
    expect(exportBefore.schemaVersion).toBe("symposium.export.v1");

    // Persisted snapshots before disablement (for unchanged assertions).
    const storesBefore = {
      observations: await db.getAll("observations"),
      connections: await db.getAll("connections"),
      revisions: await db.getAll("revisions"),
      reveals: await db.getAll("reveals"),
      researchEntries: await db.getAll("researchEntries"),
      sources: await db.getAll("sources"),
      sourceLinks: await db.getAll("sourceLinks"),
      notes: await db.getAll("notes"),
      checklists: await db.getAll("checklists"),
      checklistItems: await db.getAll("checklistItems"),
      collections: await db.getAll("collections"),
      collectionMembers: await db.getAll("collectionMembers"),
      clusters: await db.getAll("clusters"),
      suggestions: await db.getAll("suggestions"),
      generationJobs: await db.getAll("generationJobs"),
      generationQuota: await db.getAll("generationQuota"),
      attachments: await db.getAll("attachments"),
      attachmentCleanup: await db.getAll("attachmentCleanup"),
    };
    const settingsBefore = await account.getSettings();
    const credentialRawBefore = await db.get("meta", `fe10:credential:${A.userId}:groq`);
    const accountRawBefore = await db.get("meta", accountKey(A.userId));

    // ---- Disable from a separate authenticated administrator context ----
    const disabled = await admin.setUserStatus({
      userId: A.userId,
      expectedVersion: 1,
      status: "disabled",
    });
    expect(disabled.status).toBe("disabled");
    const accountRawAfterDisable = await db.get("meta", accountKey(A.userId));
    expect(accountRawAfterDisable).not.toEqual(accountRawBefore);

    // ---- All previously constructed repositories must now fail closed ----
    await Promise.all([
      expectForbidden(graph.getGraph(), "graph getGraph"),
      expectForbidden(graph.getObservation(demoIds.observations.light), "graph getObservation"),
      expectForbidden(graph.getConnection(createdConnection.id), "graph getConnection"),
      expectForbidden(graph.getLayout("canvas"), "graph getLayout"),
      expectForbidden(
        graph.patchLayout("canvas", {
          expectedVersion: layoutBefore.version,
          positions: [{ observationId: createdSelfObservation.id, x: 10, y: 20 }],
        }),
        "graph patchLayout",
      ),
      expectForbidden(
        graph.createObservation(
          { kind: "observation", title: "Blocked observation" },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "graph createObservation",
      ),
      expectForbidden(
        graph.createObservation(
          { kind: "self-observation", rawContext: richDoc("Blocked reflection") },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "graph createSelfObservation",
      ),
      expectForbidden(
        graph.createConnection(
          {
            kind: "connection",
            title: "Blocked connection",
            memberIds: [createdObservation.id, demoIds.observations.light],
          },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "graph createConnection",
      ),
      expectForbidden(
        graph.createConnection(
          {
            kind: "self-string",
            rationale: "Blocked self-string",
            memberIds: [createdSelfObservation.id, demoIds.observations.selfLight],
          },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "graph createSelfString",
      ),
      expectForbidden(
        graph.updateObservation(createdObservation.id, {
          expectedVersion: createdObservation.version,
          title: "Blocked edit",
        }),
        "graph updateObservation",
      ),
      expectForbidden(
        graph.updateConnection(createdConnection.id, {
          expectedVersion: createdConnection.version,
          title: "Blocked edit",
        }),
        "graph updateConnection",
      ),
      expectForbidden(graph.previewObservationArchive(lightBefore.id), "graph preview archive"),
      expectForbidden(
        graph.archiveObservation(createdObservation.id, { expectedVersion: createdObservation.version }),
        "graph archiveObservation",
      ),
      expectForbidden(graph.search({ text: "Light" }), "graph search"),
      expectForbidden(learning.getLearning(LIGHT_REF), "learning getLearning"),
      expectForbidden(learning.getRevisionLearning(LIGHT_REF, demoIds.revisionLight), "learning getRevisionLearning"),
      expectForbidden(learning.listRevisions(LIGHT_REF), "learning listRevisions"),
      expectForbidden(learning.reveal(LIGHT_REF, demoIds.revisionLight), "learning reveal"),
      expectForbidden(research.listEntries(LIGHT_REF), "research listEntries"),
      expectForbidden(research.listEntriesWithStatus(LIGHT_REF), "research listEntriesWithStatus"),
      expectForbidden(
        research.createEntry(
          {
            entityRef: LIGHT_REF,
            type: "hypothesis",
            title: "Blocked entry",
            content: richDoc("Blocked body"),
          },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "research createEntry",
      ),
      expectForbidden(
        research.updateEntry(researchEntry.id, {
          expectedVersion: researchEntry.version,
          title: "Blocked research edit",
          content: richDoc("Blocked research edit body"),
        }),
        "research updateEntry",
      ),
      expectForbidden(
        research.deleteEntry(researchEntry.id, { expectedVersion: researchEntry.version }),
        "research deleteEntry",
      ),
      expectForbidden(research.resolveCreateEntry(crypto.randomUUID()), "research resolveCreateEntry"),
      expectForbidden(sources.listManualSources(LIGHT_REF), "sources listManualSources"),
      expectForbidden(
        sources.createManualSource(LIGHT_REF, {
          title: "Blocked source",
          url: "https://example.org/r1/blocked-source",
          authors: [],
          publisher: null,
          publishedAt: null,
          retrievedAt: null,
          sourceType: "web",
          snippet: null,
          citationKey: null,
        }),
        "sources createManualSource",
      ),
      expectForbidden(
        sources.updateManualSource(manualSource.linkKey, {
          title: "Blocked source edit",
          url: "https://example.org/r1/blocked-source-edit",
          authors: [],
          publisher: null,
          publishedAt: null,
          retrievedAt: null,
          sourceType: "web",
          snippet: null,
          citationKey: "blocked",
        }),
        "sources updateManualSource",
      ),
      expectForbidden(attachments.listAttachments(LIGHT_REF), "attachments list"),
      expectForbidden(
        attachments.createUploadIntent({
          entityRef: LIGHT_REF,
          filename: "blocked.png",
          mime: "image/png",
          bytes: PNG_BYTES.length,
        }),
        "attachments createUploadIntent",
      ),
      expectForbidden(
        attachments.finalizeUpload(
          attachment.id,
          LIGHT_REF,
          new Blob([PNG_BYTES], { type: "image/png" }),
        ),
        "attachments finalizeUpload",
      ),
      expectForbidden(attachments.readAttachment(attachment.id, LIGHT_REF), "attachments readAttachment"),
      expectForbidden(attachments.removeAttachment(attachment.id, LIGHT_REF), "attachments removeAttachment"),
      expectForbidden(attachments.failUpload(attachment.id, LIGHT_REF), "attachments failUpload"),
      expectForbidden(generation.createJob({ operation: "observation", target: MUSIC_REF }, { idempotencyKey: crypto.randomUUID() }), "generation createJob"),
      expectForbidden(generation.getJob(genJob.id), "generation getJob"),
      expectForbidden(generation.listJobs(), "generation listJobs"),
      expectForbidden(generation.cancelJob(genJob.id), "generation cancelJob"),
      expectForbidden(generation.retryJob(genJob.id), "generation retryJob"),
      expectForbidden(generation.getQuota(), "generation getQuota"),
      expectForbidden(clusters.listClusters(), "clusters list"),
      expectForbidden(
        clusters.createCluster(
          { name: "Blocked cluster", members: [{ observationId: demoIds.observations.light, isPrimary: true }] },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "clusters create",
      ),
      expectForbidden(
        clusters.updateCluster(cluster.id, { expectedVersion: cluster.version, name: "Blocked rename" }),
        "clusters update",
      ),
      expectForbidden(clusters.deleteCluster(cluster.id, { expectedVersion: cluster.version }), "clusters delete"),
      expectForbidden(suggestions.listSuggestions(), "suggestions list"),
      expectForbidden(
        suggestions.generateSuggestions(
          { sourceObservationId: demoIds.observations.selfLight, limit: 3 },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "suggestions generate",
      ),
      expectForbidden(
        suggestions.acceptSuggestion(
          generatedSuggestions[0]!.id,
          { expectedVersion: generatedSuggestions[0]!.version },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "suggestions accept",
      ),
      expectForbidden(
        suggestions.rejectSuggestion(generatedSuggestions[0]!.id, {
          expectedVersion: generatedSuggestions[0]!.version,
        }),
        "suggestions reject",
      ),
      expectForbidden(notes.list(), "notes list"),
      expectForbidden(notes.get(note.id), "notes get"),
      expectForbidden(
        notes.create(
          { title: "Blocked note", content: richDoc("Blocked") },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "notes create",
      ),
      expectForbidden(
        notes.update(note.id, {
          expectedVersion: note.version,
          title: "Blocked edit",
          content: richDoc("Blocked edit body"),
        }),
        "notes update",
      ),
      expectForbidden(notes.archive(note.id, { expectedVersion: note.version }), "notes archive"),
      expectForbidden(checklists.list({ status: "all" }), "checklists list"),
      expectForbidden(checklists.get(checklist.id), "checklists get"),
      expectForbidden(
        checklists.create({ title: "Blocked checklist" }, { idempotencyKey: crypto.randomUUID() }),
        "checklists create",
      ),
      expectForbidden(
        checklists.update(checklist.id, { expectedVersion: checklist.version, title: "Blocked edit" }),
        "checklists update",
      ),
      expectForbidden(checklists.archive(checklist.id, checklist.version), "checklists archive"),
      expectForbidden(
        checklists.createItem(
          checklist.id,
          { title: "Blocked item" },
          { idempotencyKey: crypto.randomUUID() },
        ),
        "checklists createItem",
      ),
      expectForbidden(
        checklists.updateItem(checklistItem.id, {
          expectedVersion: checklistItem.version,
          title: "Blocked item edit",
        }),
        "checklists updateItem",
      ),
      expectForbidden(collections.list({ status: "all" }), "collections list"),
      expectForbidden(collections.get(collection.id), "collections get"),
      expectForbidden(
        collections.create({ name: "Blocked collection" }, { idempotencyKey: crypto.randomUUID() }),
        "collections create",
      ),
      expectForbidden(
        collections.update(collection.id, { expectedVersion: collection.version, name: "Blocked rename" }),
        "collections update",
      ),
      expectForbidden(
        collections.setMembers(collection.id, {
          expectedVersion: collection.version,
          members: [{ type: "observation", id: demoIds.observations.light }],
        }),
        "collections setMembers",
      ),
      expectForbidden(collections.archive(collection.id, collection.version), "collections archive"),
      expectForbidden(activity.list({ limit: 5 }), "activity list"),
      expectForbidden(workspaceAttachments.list(workspaceParent), "workspace attachments list"),
      expectForbidden(
        workspaceAttachments.createUploadTicket({
          parent: workspaceParent,
          filename: "blocked-workspace.png",
          mime: "image/png",
          bytes: PNG_BYTES.length,
        }),
        "workspace attachments createUploadTicket",
      ),
      expectForbidden(
        workspaceAttachments.finalize(uploadTicket.attachment.id),
        "workspace attachments finalize",
      ),
      expectForbidden(workspaceAttachments.content(uploadTicket.attachment.id), "workspace attachments content"),
      expectForbidden(workspaceAttachments.remove(uploadTicket.attachment.id), "workspace attachments remove"),
      expectForbidden(account.getProfile(), "account getProfile"),
      expectForbidden(account.getStats(), "account getStats"),
      expectForbidden(account.getSettings(), "account getSettings"),
      expectForbidden(
        account.updateSettings({
          expectedVersion: settingsBefore.version,
          preferences: { ...settingsBefore.preferences, language: "hi" },
        }),
        "account updateSettings",
      ),
      expectForbidden(
        account.updateProfile({
          expectedVersion: profileBefore.version,
          displayName: "Disabled edit",
        }),
        "account updateProfile",
      ),
      expectForbidden(account.listCredentials(), "account listCredentials"),
      expectForbidden(
        account.setCredential({ provider: "groq", apiKey: "disabled-account-synthetic-key" }),
        "account setCredential",
      ),
      expectForbidden(account.removeCredential({ provider: "groq" }), "account removeCredential"),
      expectForbidden(account.testCredential({ provider: "groq" }), "account testCredential"),
      expectForbidden(account.getUsageSummary(), "account getUsageSummary"),
      expectForbidden(account.getExportPreview(), "account getExportPreview"),
      expectForbidden(
        new MockAdminRepository({ database, actorId: A.userId }).getOverview(),
        "disabled account admin operation",
      ),
    ]);

    // ---- Persisted state unchanged; rejected writes never committed ----
    const storesAfter = {
      observations: await db.getAll("observations"),
      connections: await db.getAll("connections"),
      revisions: await db.getAll("revisions"),
      reveals: await db.getAll("reveals"),
      researchEntries: await db.getAll("researchEntries"),
      sources: await db.getAll("sources"),
      sourceLinks: await db.getAll("sourceLinks"),
      notes: await db.getAll("notes"),
      checklists: await db.getAll("checklists"),
      checklistItems: await db.getAll("checklistItems"),
      collections: await db.getAll("collections"),
      collectionMembers: await db.getAll("collectionMembers"),
      clusters: await db.getAll("clusters"),
      suggestions: await db.getAll("suggestions"),
      generationJobs: await db.getAll("generationJobs"),
      generationQuota: await db.getAll("generationQuota"),
      attachments: await db.getAll("attachments"),
      attachmentCleanup: await db.getAll("attachmentCleanup"),
    };
    expect(storesAfter).toEqual(storesBefore);
    expect(await accountRepo(database).getSettings().catch(() => null)).toBeNull();
    // Raw persisted settings/credentials/account contain no blocked mutation.
    const settingsRaw = await db.get("meta", `fe10:settings:${A.userId}`);
    const settingsValue = settingsRaw?.value as { version: number; preferences: { language: string } };
    expect(settingsValue.version).toBe(settingsBefore.version);
    expect(settingsValue.preferences.language).toBe(settingsBefore.preferences.language);
    expect(await db.get("meta", `fe10:credential:${A.userId}:groq`)).toEqual(credentialRawBefore);
    expect(await db.get("meta", accountKey(A.userId))).toEqual(accountRawAfterDisable);
    expect(JSON.stringify(await accountRepo(database, B).listCredentials())).not.toContain("disabled-account-synthetic-key");
    expect(JSON.stringify(await accountRepo(database, B).listCredentials())).not.toContain("r1-active-synthetic-key");

    // Positive controls: admin remains active/authorized; other accounts active;
    // repeated disable is idempotent; re-enabled account works after explicit
    // authentication policy (direct repositories require active persisted account).
    expect((await admin.getOverview()).users).toMatchObject({ active: 2, disabled: 1 });
    expect(await accountRepo(database, B).getProfile()).toMatchObject({
      displayName: "Rowan Diaz",
    });
    const disabledAgain = await admin.setUserStatus({
      userId: A.userId,
      expectedVersion: disabled.version,
      status: "disabled",
    });
    expect(disabledAgain.status).toBe("disabled");
    const reenabled = await admin.setUserStatus({
      userId: A.userId,
      expectedVersion: disabled.version,
      status: "active",
    });
    expect(reenabled.status).toBe("active");
    expect((await graph.getGraph()).nodes.length).toBeGreaterThan(0);
    expect((await account.getProfile()).displayName).toBe("Avery Chen");
  });

  it("enforces account-disable boundaries for in-flight reads/writes and session restoration/epoch invalidation", async () => {
    const { database, db } = await setupDb();
    const admin = new MockAdminRepository({
      database,
      actorId: ADMIN_ACCOUNT.userId,
      now: () => T,
    });

    // Deterministic outstanding protected read: pause before the graph read's
    // authorization/transaction boundary, disable, then release.
    let releaseRead: () => void = () => undefined;
    const readGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const heldGraph = new MockGraphRepository({
      database,
      ...A,
      beforeReadWait: () => readGate,
    });
    const pendingRead = heldGraph.getGraph();
    // Allow getGraph to reach the read gate, then disable before the check.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await admin.setUserStatus({
      userId: A.userId,
      expectedVersion: 1,
      status: "disabled",
    });
    releaseRead();
    await expectForbidden(pendingRead, "outstanding graph read during disablement");

    // Re-enable and verify positive control.
    await admin.setUserStatus({
      userId: A.userId,
      expectedVersion: 2,
      status: "active",
    });
    expect((await heldGraph.getGraph()).nodes.length).toBeGreaterThan(0);

    // Deterministic outstanding protected write during generation publish:
    // create/pause before publish transaction while active; disable; release.
    const simulator = new GenerationSimulator();
    const generation = new MockGenerationRepository({
      database,
      ...A,
      simulator,
      phaseDelayMs: 0,
      now: () => T,
    });
    const job = await generation.createJob(
      { operation: "observation", target: MUSIC_REF },
      { idempotencyKey: crypto.randomUUID() },
    );
    // Advance the active workflow to the publish barrier, then disable the
    // account. The pending publish attempt must not commit after disablement.
    simulator.holdBeforePublish();
    expect(simulator.isHeldBeforePublish).toBe(true);
    let currentJob = await generation.getJob(job.id);
    for (let index = 0; index < 10 && currentJob.state !== "publishing"; index += 1) {
      currentJob = await generation.advanceJob(job.id);
    }
    expect(currentJob.state).toBe("publishing");
    const jobBeforeDisable = await db.get("generationJobs", job.id);
    const revisionsBeforeDisable = (await db.getAll("revisions")).filter(
      (revision) => revision.entityId === MUSIC_REF.id,
    ).length;
    await admin.setUserStatus({
      userId: A.userId,
      expectedVersion: 3,
      status: "disabled",
    });
    simulator.releaseHeldGeneration();
    await expectForbidden(
      generation.advanceJob(job.id),
      "outstanding generation publish during disablement",
    );
    expect(await db.get("generationJobs", job.id)).toEqual(jobBeforeDisable);
    expect(
      (await db.getAll("revisions")).filter(
        (revision) => revision.entityId === MUSIC_REF.id,
      ).length,
    ).toBe(revisionsBeforeDisable);

    // Re-enable for runtime/session tests.
    await admin.setUserStatus({
      userId: A.userId,
      expectedVersion: 4,
      status: "active",
    });

    // ---- Runtime service epoch + session restoration semantics ----
    const storage = new Map<string, string>();
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storage.set(key, value);
        },
        removeItem: (key: string) => {
          storage.delete(key);
        },
      },
    });

    const runtimeDatabase = new DemoDatabase(`r1-runtime-${crypto.randomUUID()}`);
    const runtime = new DemoRuntime({ database: runtimeDatabase });
    await runtime.initialize();
    await runtime.signIn({ email: "avery@symposium.test", password: "demo-passphrase" });
    expect(runtime.getAuthSnapshot().status).toBe("authenticated");
    const runtimeAccount = runtime.createAccountService();
    const runtimeKnowledge = runtime.createKnowledgeService();
    expect((await runtimeAccount.getProfile()).displayName).not.toBe("Blocked");
    expect((await runtimeKnowledge.getPlaygroundData()).snapshot.nodes.length).toBeGreaterThan(0);

    // Admin disables A from a separate admin repository context. Even before
    // any notification/restore, the captured runtime service must be denied by
    // the transaction authorization gate.
    const runtimeAdmin = new MockAdminRepository({
      database: runtimeDatabase,
      actorId: ADMIN_ACCOUNT.userId,
      now: () => T,
    });
    const currentA = await runtimeAdmin.listUsers({ q: "avery.chen" });
    const avery = currentA.items[0]!;
    await runtimeAdmin.setUserStatus({
      userId: avery.userId,
      expectedVersion: avery.version,
      status: "disabled",
    });
    expect(runtime.getAuthSnapshot().status).toBe("authenticated"); // notification not yet applied
    await expectForbidden(
      runtimeKnowledge.getPlaygroundData(),
      "captured runtime service before notification",
    );
    await expectForbidden(
      runtimeAccount.getExportPreview(),
      "captured account service before notification",
    );

    // Session restoration resolves authoritative persisted status -> expired.
    await runtime.restoreAuthFromStorage();
    expect(runtime.getAuthSnapshot().status).toBe("expired");
    expect(storage.get("symposium.demo.auth.v1")).toContain('"expired"');
    await expectForbidden(runtimeAccount.getProfile(), "runtime service after expiry");
    await expectForbidden(runtimeKnowledge.getPlaygroundData(), "runtime knowledge after expiry");

    // Re-enable does not auto-resume the invalidated session; explicit sign-in
    // is required. Old epoch-bound services stay invalid even after re-auth.
    const averyDisabled = (await runtimeAdmin.listUsers({ q: "avery.chen" })).items[0]!;
    await runtimeAdmin.setUserStatus({
      userId: avery.userId,
      expectedVersion: averyDisabled.version,
      status: "active",
    });
    await runtime.restoreAuthFromStorage();
    expect(runtime.getAuthSnapshot().status).toBe("expired");
    await expectForbidden(runtimeAccount.getProfile(), "old epoch after re-enable");
    await runtime.signIn({ email: "avery@symposium.test", password: "demo-passphrase" });
    expect(runtime.getAuthSnapshot().status).toBe("authenticated");
    await expectForbidden(runtimeAccount.getProfile(), "old epoch after explicit re-auth");
    const freshAccount = runtime.createAccountService();
    const freshKnowledge = runtime.createKnowledgeService();
    expect((await freshAccount.getProfile()).displayName).toBe("Avery Chen");
    expect((await freshKnowledge.getPlaygroundData()).snapshot.nodes.length).toBeGreaterThan(0);

    // Actor switching / sign-out invalidates old runtime service epoch; an
    // in-flight runtime read rejected after switch not delivered.
    runtime.holdNextGraphReadOnce();
    const pendingRuntimeGraph = freshKnowledge.getPlaygroundData();
    await runtime.switchDemoSession("demo-session-b");
    expect(runtime.getAuthSnapshot()).toMatchObject({ status: "authenticated" });
    runtime.releaseHeldGraphRead();
    await expectForbidden(
      pendingRuntimeGraph,
      "in-flight runtime read during actor switch",
    );
    await expectForbidden(freshAccount.getProfile(), "old account service after switch");
    const rowanAccount = runtime.createAccountService();
    expect((await rowanAccount.getProfile()).displayName).toBe("Rowan Diaz");
    await runtime.signOut();
    expect(runtime.getAuthSnapshot().status).toBe("anonymous");
    await expectForbidden(rowanAccount.getProfile(), "service after sign-out");
    await expectForbidden(runtime.createKnowledgeService().getPlaygroundData(), "new service after sign-out");

    // Expiry invalidates active services too.
    await runtime.signIn({ email: "rowan@symposium.test", password: "demo-passphrase" });
    const rowanService = runtime.createAccountService();
    await runtime.expireSession();
    expect(runtime.getAuthSnapshot().status).toBe("expired");
    await expectForbidden(rowanService.getProfile(), "service after expiry");
  });

  it("fails closed for missing/malformed accounts on account-enabled databases and preserves workspace isolation", async () => {
    const { database, db } = await setupDb();
    const B_UNKNOWN_WORKSPACE = { userId: B.userId, workspaceId: A.workspaceId };
    const unknown = {
      userId: "99999999-9999-4999-8999-999999999999",
      workspaceId: A.workspaceId,
    };
    const graph = (actor: { userId: string; workspaceId: string }) =>
      new MockGraphRepository({ database, ...actor });

    await expectForbidden(graph(B_UNKNOWN_WORKSPACE).getGraph(), "user B workspace A");
    await expectForbidden(graph(unknown).getGraph(), "unknown account");
    await expectForbidden(
      new MockAdminRepository({ database, actorId: B.userId }).getOverview(),
      "regular user admin",
    );

    // Malformed persisted account fails closed.
    await db.put("meta", {
      key: accountKey(OTHER_USER_ID),
      value: { userId: OTHER_USER_ID, status: "active" },
    });
    await expectForbidden(
      graph({ userId: OTHER_USER_ID, workspaceId: A.workspaceId }).getGraph(),
      "malformed account record",
    );

    // Legacy fixture DB without account seed marker stays compatible for
    // existing repository-only fixtures (not a runtime session boundary).
    const legacy = new DemoDatabase(`r1-legacy-${crypto.randomUUID()}`);
    databases.push(legacy);
    const legacyDb = await legacy.open();
    await initializeDemoData(legacyDb);
    const legacyGraph = new MockGraphRepository({
      database: legacy,
      ...A,
    });
    expect((await legacyGraph.getGraph()).nodes.length).toBeGreaterThan(0);
  });
});
