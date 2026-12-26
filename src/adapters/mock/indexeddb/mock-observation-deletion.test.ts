import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import { MockClusterRepository } from "@/adapters/mock/indexeddb/mock-cluster-repository";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";

const database = new DemoDatabase(
  `symposium-observation-deletion-${crypto.randomUUID()}`,
);
const optionsA = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;
const optionsB = {
  database,
  workspaceId: demoIds.workspaceB,
  userId: demoIds.userB,
} as const;

function textDoc(text: string) {
  return {
    schemaVersion: 1 as const,
    doc: {
      type: "doc" as const,
      content: [
        {
          type: "paragraph" as const,
          content: [{ type: "text" as const, text }],
        },
      ],
    },
  };
}

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

describe("permanent demo deletion — Observations and Self-Observations", () => {
  it("previews accurately, fails closed on conflicts/foreign workspaces/active jobs, and cascades only owned records", async () => {
    const repo = new MockGraphRepository(optionsA);
    const notes = new MockNotesRepository(optionsA);
    const checklists = new MockChecklistRepository(optionsA);
    const clusters = new MockClusterRepository(optionsA);

    const note = await notes.create(
      {
        title: "Note referencing light",
        content: textDoc("The note survives observation deletion."),
        entities: [{ type: "observation", id: demoIds.observations.light }],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const checklist = await checklists.create(
      { title: "Checklist referencing light" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const checklistItem = await checklists.createItem(
      checklist.id,
      {
        title: "Linked task survives",
        entities: [{ type: "observation", id: demoIds.observations.light }],
      },
      { idempotencyKey: crypto.randomUUID() },
    );
    const cluster = await clusters.createCluster(
      {
        name: "Deletion preview cluster",
        members: [{ observationId: demoIds.observations.light, isPrimary: true }],
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    // Simulate an active AI generation job targeting the observation.
    const db = await database.open();
    const activeJobId = crypto.randomUUID();
    await db.put("generationJobs", {
      id: activeJobId,
      workspaceId: demoIds.workspaceA,
      requestedBy: demoIds.userA,
      state: "queued",
      target: { type: "observation", id: demoIds.observations.light },
      createdAt: new Date().toISOString(),
    } as never);

    const blockedPreview = await repo.previewObservationDelete(
      demoIds.observations.light,
    );
    expect(blockedPreview.kind).toBe("observation");
    expect(blockedPreview.title).toBeTruthy();
    expect(blockedPreview.counts.activeGenerationJobs).toBe(1);
    expect(
      blockedPreview.affectedRelationships.map((item) => item.id).sort(),
    ).toEqual(
      [
        demoIds.relationships.lightMusic,
        demoIds.relationships.lightWave,
        demoIds.relationships.selfLightToLight,
      ].sort(),
    );
    expect(blockedPreview.counts.deletedResearchEntries).toBeGreaterThanOrEqual(1);
    expect(blockedPreview.counts.deletedRevisions).toBeGreaterThanOrEqual(1);
    expect(blockedPreview.counts.removedNoteLinks).toBe(1);
    expect(blockedPreview.counts.removedChecklistLinks).toBe(1);
    expect(blockedPreview.counts.removedClusterMemberships).toBe(1);
    expect(blockedPreview.counts.removedLayoutPositions).toBeGreaterThanOrEqual(1);

    await expect(
      repo.deleteObservation(demoIds.observations.light, { expectedVersion: 1 }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("active AI generation"),
    });
    // Nothing was deleted while the job was active.
    expect(await repo.getObservation(demoIds.observations.light)).toMatchObject({
      id: demoIds.observations.light,
    });
    await db.delete("generationJobs", activeJobId);

    const preview = await repo.previewObservationDelete(
      demoIds.observations.light,
    );
    expect(preview.counts.activeGenerationJobs).toBe(0);

    // Stale version and foreign workspace both fail closed.
    await expect(
      repo.deleteObservation(demoIds.observations.light, {
        expectedVersion: preview.version + 1,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      new MockGraphRepository(optionsB).deleteObservation(
        demoIds.observations.light,
        { expectedVersion: preview.version },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      new MockGraphRepository(optionsB).previewObservationDelete(
        demoIds.observations.light,
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    const result = await repo.deleteObservation(
      demoIds.observations.light,
      { expectedVersion: preview.version },
    );
    expect(result).toEqual({
      entityType: "observation",
      entityId: demoIds.observations.light,
      deletedRelationshipIds: [
        demoIds.relationships.lightMusic,
        demoIds.relationships.lightWave,
        demoIds.relationships.selfLightToLight,
      ].sort((a, b) => a.localeCompare(b)),
    });

    // Deleted observation and every incident relationship are gone.
    await expect(repo.getObservation(demoIds.observations.light)).rejects.toMatchObject({
      code: "not_found",
    });
    for (const relationshipId of result.deletedRelationshipIds) {
      await expect(repo.getConnection(relationshipId)).rejects.toMatchObject({
        code: "not_found",
      });
      expect(await db.get("connectionMembers", `${demoIds.workspaceA}:${relationshipId}`)).toBeUndefined();
    }
    await expect(
      repo.previewObservationDelete(demoIds.observations.light),
    ).rejects.toMatchObject({ code: "not_found" });

    // Other knowledge entities survive, including other members of deleted relationships.
    for (const survivor of [
      demoIds.observations.music,
      demoIds.observations.wavePhenomena,
      demoIds.observations.selfLight,
      demoIds.observations.fourier,
    ]) {
      expect(await repo.getObservation(survivor)).toMatchObject({ id: survivor });
    }
    for (const relationship of [
      demoIds.relationships.musicFourier,
      demoIds.relationships.selfLightToChord,
      demoIds.relationships.fourierSignal,
    ]) {
      expect(await repo.getConnection(relationship)).toMatchObject({ id: relationship });
    }

    // Owned research, revisions, layout positions, backlink rows and cluster memberships were removed.
    expect(await db.get("researchEntries", demoIds.research.lightHypothesis)).toBeUndefined();
    expect(
      await db.getAllFromIndex("revisions", "by-entity", [
        demoIds.workspaceA,
        "observation",
        demoIds.observations.light,
      ]),
    ).toEqual([]);
    expect(
      await db.getAllFromIndex("layoutPositions", "by-observation", [
        demoIds.workspaceA,
        demoIds.observations.light,
      ]),
    ).toEqual([]);
    expect(
      await db.getAllFromIndex("noteEntities", "by-entity", [
        demoIds.workspaceA,
        "observation",
        demoIds.observations.light,
      ]),
    ).toEqual([]);
    expect(
      await db.getAllFromIndex("checklistItemEntities", "by-entity", [
        demoIds.workspaceA,
        "observation",
        demoIds.observations.light,
      ]),
    ).toEqual([]);
    expect(
      await db.getAllFromIndex("clusterMembers", "by-observation", [
        demoIds.workspaceA,
        demoIds.observations.light,
      ]),
    ).toEqual([]);

    // Referencing notes, checklist items, clusters and the source library survive.
    const survivingNote = await notes.get(note.id);
    expect(survivingNote.entities).toEqual([]);
    const survivingChecklist = await checklists.get(checklist.id);
    expect(survivingChecklist.items.map((item) => item.id)).toEqual([checklistItem.id]);
    expect(survivingChecklist.items[0]?.entities).toEqual([]);
    const listedClusters = await clusters.listClusters();
    expect(listedClusters.find((item) => item.id === cluster.id)?.members).toEqual([]);
    expect(await db.get("sources", demoIds.sources.lightRevealed)).toBeDefined();

    const activity = await db.getAllFromIndex("activityEvents", "by-workspace", demoIds.workspaceA);
    expect(
      activity.some((event) => event.entityId === demoIds.observations.light),
    ).toBe(false);

    // Second delete fails closed as not found.
    await expect(
      repo.deleteObservation(demoIds.observations.light, {
        expectedVersion: preview.version,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("deletes a Self-Observation with its Self-String and keeps other self entities", async () => {
    const repo = new MockGraphRepository(optionsA);
    const preview = await repo.previewObservationDelete(
      demoIds.observations.selfLight,
    );
    expect(preview.kind).toBe("self-observation");
    expect(preview.affectedRelationships.map((item) => item.id)).toEqual([
      demoIds.relationships.selfLightToChord,
    ]);

    const result = await repo.deleteObservation(
      demoIds.observations.selfLight,
      { expectedVersion: preview.version },
    );
    expect(result.deletedRelationshipIds).toEqual([
      demoIds.relationships.selfLightToChord,
    ]);
    await expect(
      repo.getObservation(demoIds.observations.selfLight),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      repo.getConnection(demoIds.relationships.selfLightToChord),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(
      await repo.getObservation(demoIds.observations.selfChord),
    ).toMatchObject({ id: demoIds.observations.selfChord });
    expect(
      await repo.getObservation(demoIds.observations.music),
    ).toMatchObject({ id: demoIds.observations.music });
  });
});
