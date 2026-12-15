import type { EntityRef, ISODate, UUID } from "@/domain/contracts";
import { richDocFromPlainText, type RichBlocks } from "@/domain/content";
import { stage1Schema, stage2Schema } from "@/domain/research";

import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import type {
  ConnectionRecord,
  ObservationRecord,
  RevealRecord,
  RevisionRecord,
  SourceLinkRecord,
  SourceRecord,
} from "@/adapters/mock/indexeddb/schema";

export interface HistorySession {
  readonly workspaceId: UUID;
  readonly userId: UUID;
}

export interface ResearchedRelationshipFixture {
  readonly entityRef: EntityRef;
  readonly activeRevisionId: UUID;
  readonly historicalRevisionId: UUID;
  readonly allRevisionIds: readonly UUID[];
  readonly memberIds: readonly UUID[];
  readonly researchEntryIds: readonly UUID[];
  readonly sourceIds: readonly UUID[];
  readonly sourceLinkIds: readonly string[];
  readonly revealRevisionIds: readonly UUID[];
  readonly canary: string;
}

export interface ResearchedObservationFixture {
  readonly entityRef: EntityRef;
  readonly activeRevisionId: UUID;
  readonly historicalRevisionId: UUID;
  readonly allRevisionIds: readonly UUID[];
  readonly researchEntryIds: readonly UUID[];
  readonly sourceIds: readonly UUID[];
  readonly sourceLinkIds: readonly string[];
  readonly revealRevisionIds: readonly UUID[];
  readonly canary: string;
}

export interface HistoryInspection {
  readonly revisionIds: readonly UUID[];
  readonly memberSnapshots: readonly (readonly UUID[] | null)[];
  readonly stage1RevisionIds: readonly UUID[];
  readonly stage2RevisionIds: readonly UUID[];
  readonly researchEntryIds: readonly UUID[];
  readonly revealKeys: readonly string[];
  readonly sourceLinkIds: readonly string[];
  readonly sourceLinkVisibilities: Readonly<Record<string, string>>;
  readonly layoutPositionCount: number;
}

const CREATED_AT: ISODate = "2026-12-15T09:00:00.000Z";

function blocks(text: string): RichBlocks {
  return {
    schemaVersion: 1,
    blocks: [
      { type: "paragraph", inlines: [{ type: "text", text }] },
    ],
  };
}

function stage1Fixture(sourceId: UUID, label: string) {
  return stage1Schema.parse({
    schemaVersion: 1,
    originators: [],
    historicalPeriod: null,
    originalContext: blocks(`${label} original context`),
    significance: blocks(`${label} significance`),
    bottleneck: blocks(`${label} bottleneck`),
    problemStatement: blocks(`${label} problem statement`),
    investigationQuestions: [blocks(`${label} question`)],
    sourceIds: [sourceId],
  });
}

function stage2Fixture(sourceId: UUID, label: string, canary: string) {
  return stage2Schema.parse({
    schemaVersion: 1,
    coreSolution: blocks(`${canary} ${label} solution`),
    mechanism: blocks(`${label} mechanism`),
    timeline: [],
    originalBreakthrough: null,
    intermediateWorkarounds: [],
    modernDevelopments: [],
    limitations: [],
    crossDimensionalFraming: [],
    claims: [],
    sourceIds: [sourceId],
  });
}

function makeSource(session: HistorySession, title: string): SourceRecord {
  return {
    id: crypto.randomUUID(),
    workspaceId: session.workspaceId,
    createdBy: session.userId,
    title,
    url: "https://example.org/researched-fixture",
    authors: ["Fixture"],
    publisher: "Symposium Test",
    publishedAt: CREATED_AT,
    retrievedAt: CREATED_AT,
    sourceType: "web",
    snippet: `${title} safe snippet`,
  };
}

function link(
  session: HistorySession,
  ref: EntityRef,
  revisionId: UUID,
  sourceId: UUID,
  visibility: SourceLinkRecord["visibility"],
): SourceLinkRecord {
  return {
    key: `${sourceId}:${ref.type}:${ref.id}:${revisionId}:${visibility}`,
    workspaceId: session.workspaceId,
    sourceId,
    entityType: ref.type,
    entityId: ref.id,
    revisionId,
    citationKey: null,
    visibility,
  };
}

export async function seedResearchedRelationship(
  database: DemoDatabase,
  session: HistorySession,
): Promise<ResearchedRelationshipFixture> {
  const graph = new MockGraphRepository({
    database,
    workspaceId: session.workspaceId,
    userId: session.userId,
  });
  const research = new MockResearchRepository({
    database,
    workspaceId: session.workspaceId,
    userId: session.userId,
  });
  const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

  const first = await graph.createObservation(
    { kind: "observation", title: `History member A ${crypto.randomUUID()}` },
    mutation(),
  );
  const second = await graph.createObservation(
    { kind: "observation", title: `History member B ${crypto.randomUUID()}` },
    mutation(),
  );
  const connection = await graph.createConnection(
    {
      kind: "connection",
      title: `Researched relationship ${crypto.randomUUID()}`,
      memberIds: [first.id, second.id],
    },
    mutation(),
  );
  const ref: EntityRef = { type: "connection", id: connection.id };

  const historicalRevisionId = crypto.randomUUID();
  const activeRevisionId = crypto.randomUUID();
  const canary = `RESEARCHED_CANARY_${crypto.randomUUID()}`;

  const sourcePreHistorical = makeSource(session, "Historical pre-reveal source");
  const sourcePostHistorical = makeSource(session, "Historical post-reveal source");
  const sourcePreActive = makeSource(session, "Active pre-reveal source");
  const sourcePostActive = makeSource(session, "Active post-reveal source");

  const revisions: RevisionRecord[] = [
    {
      id: historicalRevisionId,
      workspaceId: session.workspaceId,
      entityType: "connection",
      entityId: connection.id,
      revisionNo: 1,
      stage1: stage1Fixture(sourcePreHistorical.id, "Historical"),
      stage2: stage2Fixture(
        sourcePostHistorical.id,
        "Historical",
        canary,
      ),
      memberSnapshot: {
        memberIds: [first.id, second.id],
        inputVersions: {
          [first.id]: first.version,
          [second.id]: second.version,
        },
      },
      schemaVersion: 1,
      provenance: { source: "research-fixture" },
      createdBy: session.userId,
      createdAt: CREATED_AT,
    },
    {
      id: activeRevisionId,
      workspaceId: session.workspaceId,
      entityType: "connection",
      entityId: connection.id,
      revisionNo: 2,
      stage1: stage1Fixture(sourcePreActive.id, "Active"),
      stage2: stage2Fixture(sourcePostActive.id, "Active", canary),
      memberSnapshot: {
        memberIds: [first.id, second.id],
        inputVersions: {
          [first.id]: first.version,
          [second.id]: second.version,
        },
      },
      schemaVersion: 1,
      provenance: { source: "research-fixture" },
      createdBy: session.userId,
      createdAt: CREATED_AT,
    },
  ];

  const reveals: RevealRecord[] = [
    {
      key: `${session.workspaceId}:${session.userId}:connection:${connection.id}:${historicalRevisionId}`,
      workspaceId: session.workspaceId,
      userId: session.userId,
      entityType: "connection",
      entityId: connection.id,
      revisionId: historicalRevisionId,
      revealedAt: CREATED_AT,
    },
  ];

  const sourceLinks: SourceLinkRecord[] = [
    link(session, ref, historicalRevisionId, sourcePreHistorical.id, "pre_reveal"),
    link(session, ref, historicalRevisionId, sourcePostHistorical.id, "post_reveal"),
    link(session, ref, activeRevisionId, sourcePreActive.id, "pre_reveal"),
    link(session, ref, activeRevisionId, sourcePostActive.id, "post_reveal"),
  ];

  const db = await database.open();
  const tx = db.transaction(
    ["connections", "revisions", "reveals", "sources", "sourceLinks"],
    "readwrite",
  );
  const current = await tx.objectStore("connections").get(connection.id);
  if (!current) {
    tx.abort();
    throw new Error("Researched relationship fixture lost its connection.");
  }
  await tx.objectStore("connections").put({
    ...current,
    status: "ready",
    activeRevisionId,
  } satisfies ConnectionRecord);
  for (const revision of revisions) {
    await tx.objectStore("revisions").put(revision);
  }
  for (const reveal of reveals) {
    await tx.objectStore("reveals").put(reveal);
  }
  for (const source of [
    sourcePreHistorical,
    sourcePostHistorical,
    sourcePreActive,
    sourcePostActive,
  ]) {
    await tx.objectStore("sources").put(source);
  }
  for (const sourceLink of sourceLinks) {
    await tx.objectStore("sourceLinks").put(sourceLink);
  }
  await tx.done;

  const researchRelationship = await research.createEntry(
    {
      entityRef: ref,
      type: "hypothesis",
      content: richDocFromPlainText("Preserved researched relationship hypothesis"),
    },
    mutation(),
  );
  const researchObservation = await research.createEntry(
    {
      entityRef: { type: "observation", id: first.id },
      type: "investigation",
      content: richDocFromPlainText("Preserved endpoint research"),
    },
    mutation(),
  );

  return {
    entityRef: ref,
    activeRevisionId,
    historicalRevisionId,
    allRevisionIds: [historicalRevisionId, activeRevisionId],
    memberIds: [first.id, second.id],
    researchEntryIds: [researchRelationship.id, researchObservation.id],
    sourceIds: [
      sourcePreHistorical.id,
      sourcePostHistorical.id,
      sourcePreActive.id,
      sourcePostActive.id,
    ],
    sourceLinkIds: sourceLinks.map((item) => item.key),
    revealRevisionIds: [historicalRevisionId],
    canary,
  };
}

export async function seedResearchedObservation(
  database: DemoDatabase,
  session: HistorySession,
): Promise<ResearchedObservationFixture> {
  const graph = new MockGraphRepository({
    database,
    workspaceId: session.workspaceId,
    userId: session.userId,
  });
  const research = new MockResearchRepository({
    database,
    workspaceId: session.workspaceId,
    userId: session.userId,
  });
  const mutation = () => ({ idempotencyKey: crypto.randomUUID() });

  const observation = await graph.createObservation(
    {
      kind: "observation",
      title: `Researched observation ${crypto.randomUUID()}`,
      safeSummary: "Researched observation fixture",
    },
    mutation(),
  );
  const ref: EntityRef = { type: "observation", id: observation.id };

  const historicalRevisionId = crypto.randomUUID();
  const activeRevisionId = crypto.randomUUID();
  const canary = `RESEARCHED_OBSERVATION_CANARY_${crypto.randomUUID()}`;

  const sourcePreHistorical = makeSource(session, "Observation history pre source");
  const sourcePostHistorical = makeSource(session, "Observation history post source");
  const sourcePreActive = makeSource(session, "Observation active pre source");
  const sourcePostActive = makeSource(session, "Observation active post source");

  const revisions: RevisionRecord[] = [
    {
      id: historicalRevisionId,
      workspaceId: session.workspaceId,
      entityType: "observation",
      entityId: observation.id,
      revisionNo: 1,
      stage1: stage1Fixture(sourcePreHistorical.id, "Observation historical"),
      stage2: stage2Fixture(
        sourcePostHistorical.id,
        "Observation historical",
        canary,
      ),
      memberSnapshot: null,
      schemaVersion: 1,
      provenance: { source: "research-fixture" },
      createdBy: session.userId,
      createdAt: CREATED_AT,
    },
    {
      id: activeRevisionId,
      workspaceId: session.workspaceId,
      entityType: "observation",
      entityId: observation.id,
      revisionNo: 2,
      stage1: stage1Fixture(sourcePreActive.id, "Observation active"),
      stage2: stage2Fixture(sourcePostActive.id, "Observation active", canary),
      memberSnapshot: null,
      schemaVersion: 1,
      provenance: { source: "research-fixture" },
      createdBy: session.userId,
      createdAt: CREATED_AT,
    },
  ];

  const reveals: RevealRecord[] = [
    {
      key: `${session.workspaceId}:${session.userId}:observation:${observation.id}:${historicalRevisionId}`,
      workspaceId: session.workspaceId,
      userId: session.userId,
      entityType: "observation",
      entityId: observation.id,
      revisionId: historicalRevisionId,
      revealedAt: CREATED_AT,
    },
  ];

  const sourceLinks: SourceLinkRecord[] = [
    link(session, ref, historicalRevisionId, sourcePreHistorical.id, "pre_reveal"),
    link(session, ref, historicalRevisionId, sourcePostHistorical.id, "post_reveal"),
    link(session, ref, activeRevisionId, sourcePreActive.id, "pre_reveal"),
    link(session, ref, activeRevisionId, sourcePostActive.id, "post_reveal"),
  ];

  const db = await database.open();
  const tx = db.transaction(
    ["observations", "revisions", "reveals", "sources", "sourceLinks"],
    "readwrite",
  );
  const current = await tx.objectStore("observations").get(observation.id);
  if (!current) {
    tx.abort();
    throw new Error("Researched observation fixture lost its observation.");
  }
  await tx.objectStore("observations").put({
    ...current,
    status: "ready",
    activeRevisionId,
  } satisfies ObservationRecord);
  for (const revision of revisions) {
    await tx.objectStore("revisions").put(revision);
  }
  for (const reveal of reveals) {
    await tx.objectStore("reveals").put(reveal);
  }
  for (const source of [
    sourcePreHistorical,
    sourcePostHistorical,
    sourcePreActive,
    sourcePostActive,
  ]) {
    await tx.objectStore("sources").put(source);
  }
  for (const sourceLink of sourceLinks) {
    await tx.objectStore("sourceLinks").put(sourceLink);
  }
  await tx.done;

  const researchEntry = await research.createEntry(
    {
      entityRef: ref,
      type: "hypothesis",
      content: richDocFromPlainText("Preserved researched observation hypothesis"),
    },
    mutation(),
  );

  const layout = await graph.getLayout("canvas");
  await graph.patchLayout("canvas", {
    expectedVersion: layout.version,
    positions: [{ observationId: observation.id, x: 320, y: 640 }],
  });

  return {
    entityRef: ref,
    activeRevisionId,
    historicalRevisionId,
    allRevisionIds: [historicalRevisionId, activeRevisionId],
    researchEntryIds: [researchEntry.id],
    sourceIds: [
      sourcePreHistorical.id,
      sourcePostHistorical.id,
      sourcePreActive.id,
      sourcePostActive.id,
    ],
    sourceLinkIds: sourceLinks.map((item) => item.key),
    revealRevisionIds: [historicalRevisionId],
    canary,
  };
}

export async function inspectHistory(
  database: DemoDatabase,
  session: HistorySession,
  ref: EntityRef,
): Promise<HistoryInspection> {
  const db = await database.open();
  const scope: [string, string, string] = [
    session.workspaceId,
    ref.type,
    ref.id,
  ];
  const revisions = (
    await db.getAllFromIndex("revisions", "by-entity", scope)
  ).sort((a, b) => a.revisionNo - b.revisionNo);
  const research = await db.getAllFromIndex("researchEntries", "by-entity", scope);
  const reveals = await db.getAllFromIndex("reveals", "by-entity", [
    session.workspaceId,
    session.userId,
    ref.type,
    ref.id,
  ]);
  const sourceLinks = await db.getAllFromIndex("sourceLinks", "by-entity", scope);
  const layoutPositionCount =
    ref.type === "observation"
      ? await db.countFromIndex("layoutPositions", "by-observation", [
          session.workspaceId,
          ref.id,
        ])
      : 0;

  return {
    revisionIds: revisions.map((revision) => revision.id),
    memberSnapshots: revisions.map((revision) =>
      revision.memberSnapshot?.memberIds
        ? [...revision.memberSnapshot.memberIds]
        : null,
    ),
    stage1RevisionIds: revisions
      .filter((revision) => revision.stage1)
      .map((revision) => revision.id),
    stage2RevisionIds: revisions
      .filter((revision) => revision.stage2)
      .map((revision) => revision.id),
    researchEntryIds: research.map((entry) => entry.id),
    revealKeys: reveals.map((reveal) => reveal.key),
    sourceLinkIds: sourceLinks.map((item) => item.key),
    sourceLinkVisibilities: Object.fromEntries(
      sourceLinks.map((item) => [item.key, item.visibility]),
    ),
    layoutPositionCount,
  };
}


