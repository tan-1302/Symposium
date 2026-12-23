import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import {
  MockActivityRepository,
  MockCollectionRepository,
} from "@/adapters/mock/indexeddb/mock-collection-repository";

const database = new DemoDatabase(
  `symposium-fe08-collections-${crypto.randomUUID()}`,
);
const optionsA = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

describe("FE-08 collections and activity (BE-05 parity)", () => {
  it("manages ordered collection membership with safe metadata and activity records", async () => {
    const collections = new MockCollectionRepository(optionsA);
    const key = crypto.randomUUID();
    const created = await collections.create(
      { name: "Wave studies", description: "Ordered reading set" },
      { idempotencyKey: key },
    );
    expect(created).toMatchObject({
      status: "active",
      version: 1,
      members: [],
    });
    const replay = await collections.create(
      { name: "Wave studies", description: "Ordered reading set" },
      { idempotencyKey: key },
    );
    expect(replay.id).toBe(created.id);
    await expect(
      collections.create(
        { name: "Different" },
        { idempotencyKey: key },
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const refs = [
      { type: "observation" as const, id: demoIds.observations.wavePhenomena },
      { type: "connection" as const, id: demoIds.relationships.lightWave },
    ];
    const withMembers = await collections.setMembers(created.id, {
      expectedVersion: created.version,
      members: refs,
    });
    expect(withMembers.version).toBe(2);
    expect(withMembers.members.map((member) => member.entityRef)).toEqual(refs);
    expect(withMembers.members.map((member) => member.ordinal)).toEqual([0, 1]);
    expect(withMembers.members[0]).toMatchObject({
      title: expect.any(String),
      safeSummary: expect.any(String),
      archived: false,
    });

    await expect(
      collections.setMembers(created.id, {
        expectedVersion: created.version,
        members: refs,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      collections.setMembers(created.id, {
        expectedVersion: withMembers.version,
        members: [refs[0]!, refs[0]!],
      }),
    ).rejects.toMatchObject({ code: "validation" });

    const summary = (await collections.list()).items.find(
      (item) => item.id === created.id,
    );
    expect(summary).toMatchObject({ memberCount: 2 });

    const activity = new MockActivityRepository(optionsA);
    const events = await activity.list({ limit: 50 });
    expect(events.items.some((event) => event.event === "collection.created")).toBe(true);
    expect(
      events.items.some((event) => event.event === "collection.members_changed"),
    ).toBe(true);
    expect(
      events.items.every((event) => event.entityId !== undefined),
    ).toBe(true);

    const archived = await collections.archive(created.id, withMembers.version);
    expect(archived.status).toBe("archived");
    expect(
      (await collections.list({ status: "active" })).items.some(
        (item) => item.id === created.id,
      ),
    ).toBe(false);
    expect(
      (await collections.list({ status: "archived" })).items.some(
        (item) => item.id === created.id,
      ),
    ).toBe(true);
    const restored = await collections.update(created.id, {
      expectedVersion: archived.version,
      status: "active",
    });
    expect(restored.status).toBe("active");
  });

  it("isolates collections by workspace and rejects foreign members", async () => {
    const repoA = new MockCollectionRepository(optionsA);
    const repoB = new MockCollectionRepository({
      database,
      workspaceId: demoIds.workspaceB,
      userId: demoIds.userB,
    });
    const collection = await repoA.create(
      { name: "A collection" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect((await repoB.list({ status: "all" })).items).toHaveLength(0);
    await expect(repoB.get(collection.id)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      repoB.update(collection.id, {
        expectedVersion: collection.version,
        name: "Cross-workspace",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      repoB.archive(collection.id, collection.version),
    ).rejects.toMatchObject({ code: "not_found" });

    const workspaceBCollection = await repoB.create(
      { name: "B collection" },
      { idempotencyKey: crypto.randomUUID() },
    );
    await expect(
      repoB.setMembers(workspaceBCollection.id, {
        expectedVersion: workspaceBCollection.version,
        members: [
          { type: "observation", id: demoIds.observations.light },
        ],
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
