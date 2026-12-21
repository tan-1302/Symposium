import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SymposiumError } from "@/domain/contracts";
import { richDocFromPlainText } from "@/domain/content";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockSourceRepository } from "@/adapters/mock/indexeddb/mock-source-repository";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { KnowledgeService } from "@/application/services/knowledge-service";
import { asAppSession, defaultDemoSession } from "@/adapters/mock/demo-sessions";

const dbName = `symposium-fe04-${crypto.randomUUID()}`;
const database = new DemoDatabase(dbName);
const options = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;
const lightRef = {
  type: "observation" as const,
  id: demoIds.observations.light,
};
const musicRef = {
  type: "observation" as const,
  id: demoIds.observations.music,
};

beforeAll(async () => {
  const db = await database.open();
  await initializeDemoData(db);
});

afterAll(async () => {
  await database.delete();
});

describe("FE-04 research workspace adapters", () => {
  it("recovers from a failed research save without duplicating on retry", async () => {
    let failOnce = true;
    const research = new MockResearchRepository({
      ...options,
      beforeWrite: () => {
        if (!failOnce) return;
        failOnce = false;
        throw new SymposiumError(
          "transient",
          "Simulated research save failure. Your draft is preserved; retry to save.",
        );
      },
    });
    const key = crypto.randomUUID();
    const input = {
      entityRef: lightRef,
      type: "investigation" as const,
      content: richDocFromPlainText("Retry-safe investigation"),
    };

    await expect(
      research.createEntry(input, { idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "transient" });

    const created = await research.createEntry(input, { idempotencyKey: key });
    const replay = await research.createEntry(input, { idempotencyKey: key });
    expect(replay.id).toBe(created.id);

    const stored = await new MockResearchRepository(options).listEntries(lightRef);
    expect(
      stored.filter((entry) => entry.id === created.id),
    ).toHaveLength(1);
  });

  it("isolates research entries between entities and workspaces", async () => {
    const research = new MockResearchRepository(options);
    const created = await research.createEntry(
      {
        entityRef: musicRef,
        type: "raw_thought",
        content: richDocFromPlainText("Music-only reflection"),
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    const music = await research.listEntries(musicRef);
    expect(music.some((entry) => entry.id === created.id)).toBe(true);

    const light = await research.listEntries(lightRef);
    expect(light.some((entry) => entry.id === created.id)).toBe(false);

    const otherWorkspace = new MockResearchRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    await expect(otherWorkspace.listEntries(musicRef)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      otherWorkspace.updateEntry(created.id, {
        expectedVersion: created.version,
        content: richDocFromPlainText("Cross-workspace edit"),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      otherWorkspace.deleteEntry(created.id, {
        expectedVersion: created.version,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("exposes safe revision metadata through the knowledge service", async () => {
    const service = new KnowledgeService({
      graph: new MockGraphRepository(options),
      learning: new MockLearningRepository(options),
      research: new MockResearchRepository(options),
      sources: new MockSourceRepository(options),
      attachments: new MockAttachmentRepository(options),
      generation: new MockGenerationRepository(options),
      session: asAppSession(defaultDemoSession),
    });

    const revisions = await service.listRevisions(lightRef);
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({
      revisionNo: 1,
      stage1Available: true,
      stage2State: "locked",
    });
    expect(JSON.stringify(revisions)).not.toContain(STAGE2_CANARY);

    const selfRef = {
      type: "observation" as const,
      id: demoIds.observations.selfLight,
    };
    const learning = await service.getLearning(selfRef);
    expect(learning.revisionId).toBeNull();
    expect(learning.stage1).toBeNull();
    expect(learning.stage2.state).toBe("not_generated");
    expect(learning.sources).toEqual([]);
  });
});
