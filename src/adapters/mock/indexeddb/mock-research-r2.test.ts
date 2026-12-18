import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseRichDoc, type RichDoc } from "@/domain/content";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockSourceRepository } from "@/adapters/mock/indexeddb/mock-source-repository";
import type { ResearchEntryRecord } from "@/adapters/mock/indexeddb/schema";

const database = new DemoDatabase(`symposium-r2-research-${crypto.randomUUID()}`);
const options = {
  database,
  workspaceId: demoIds.workspaceA,
  userId: demoIds.userA,
} as const;
const otherOptions = {
  database,
  workspaceId: demoIds.workspaceB,
  userId: demoIds.userB,
} as const;
const lightRef = {
  type: "observation" as const,
  id: demoIds.observations.light,
};
const evolutionRef = {
  type: "observation" as const,
  id: demoIds.observations.evolution,
};
const RAW_CANARY = "R2_RAW_PRIVATE_CONTENT_CANARY_DO_NOT_LEAK";

function richDoc(text: string): RichDoc {
  return parseRichDoc({
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text }] },
      ],
    },
  });
}

beforeAll(async () => {
  const db = await database.open();
  await initializeDemoData(db);
});

afterAll(async () => {
  await database.delete();
});

describe("FE-04-R2 research creation identity recovery", () => {
  it("resolves creation keys without rotating them and still rejects mismatched retries", async () => {
    const research = new MockResearchRepository(options);
    const key = crypto.randomUUID();
    const created = await research.createEntry(
      {
        entityRef: lightRef,
        type: "hypothesis",
        title: "R2 idempotent creation",
        content: richDoc("First committed body"),
      },
      { idempotencyKey: key },
    );

    await expect(research.resolveCreateEntry(key)).resolves.toEqual({
      status: "created",
      entry: created,
    });
    await expect(
      research.resolveCreateEntry(crypto.randomUUID()),
    ).resolves.toEqual({ status: "unused" });

    await expect(
      research.createEntry(
        {
          entityRef: lightRef,
          type: "hypothesis",
          title: "R2 idempotent creation",
          content: richDoc("Different draft body"),
        },
        { idempotencyKey: key },
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const entries = (await research.listEntries(lightRef)).filter(
      (entry) => entry.title === "R2 idempotent creation",
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.id).toBe(created.id);
    expect(entries[0]?.version).toBe(1);

    const other = new MockResearchRepository(otherOptions);
    await expect(other.resolveCreateEntry(key)).resolves.toEqual({
      status: "unused",
    });
    const otherUser = new MockResearchRepository({
      database,
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    });
    await expect(otherUser.resolveCreateEntry(key)).resolves.toEqual({
      status: "unused",
    });
  });

  it("recovers a committed creation after an interrupted response and updates the original entry", async () => {
    const research = new MockResearchRepository(options);
    const key = crypto.randomUUID();
    // Simulate creation committing while the client never receives the result.
    const committed = await research.createEntry(
      {
        entityRef: lightRef,
        type: "hypothesis",
        title: "R2 interrupted response",
        content: richDoc("Committed body before interruption"),
      },
      { idempotencyKey: key },
    );

    const resolution = await research.resolveCreateEntry(key);
    expect(resolution.status).toBe("created");
    if (resolution.status !== "created") return;
    expect(resolution.entry.id).toBe(committed.id);

    const updated = await research.updateEntry(committed.id, {
      expectedVersion: 1,
      content: richDoc("Pending local body after reload"),
    });
    expect(updated.id).toBe(committed.id);
    expect(updated.version).toBe(2);

    const matching = (await research.listEntries(lightRef)).filter(
      (entry) => entry.title === "R2 interrupted response",
    );
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({
      id: committed.id,
      version: 2,
      content: richDoc("Pending local body after reload"),
    });
  });

  it("serializes overlapping same-key creation requests into one entry", async () => {
    const research = new MockResearchRepository(options);
    const key = crypto.randomUUID();
    const input = {
      entityRef: lightRef,
      type: "investigation" as const,
      title: "R2 overlapping explicit save",
      content: richDoc("Overlapping body"),
    };
    const [first, second] = await Promise.all([
      research.createEntry(input, { idempotencyKey: key }),
      research.createEntry(input, { idempotencyKey: key }),
    ]);
    expect(first.id).toBe(second.id);
    const matching = (await research.listEntries(lightRef)).filter(
      (entry) => entry.title === "R2 overlapping explicit save",
    );
    expect(matching).toHaveLength(1);
    expect(matching[0]?.version).toBe(1);
  });

  it("never resurrects a deleted entry and reports the consumed creation key as missing", async () => {
    const research = new MockResearchRepository(options);
    const key = crypto.randomUUID();
    const input = {
      entityRef: lightRef,
      type: "raw_thought" as const,
      title: "R2 deleted creation",
      content: richDoc("Deleted body"),
    };
    const created = await research.createEntry(input, { idempotencyKey: key });
    await research.deleteEntry(created.id, { expectedVersion: 1 });

    await expect(research.resolveCreateEntry(key)).resolves.toEqual({
      status: "missing",
      entryId: created.id,
    });
    await expect(
      research.createEntry(input, { idempotencyKey: key }),
    ).rejects.toMatchObject({ code: "internal" });
    await expect(
      research.updateEntry(created.id, {
        expectedVersion: 1,
        content: richDoc("Stale update"),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(
      (await research.listEntries(lightRef)).some(
        (entry) => entry.id === created.id,
      ),
    ).toBe(false);

    const other = new MockResearchRepository(otherOptions);
    await expect(other.listEntries(lightRef)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("FE-04-R2 malformed research metadata handling", () => {
  it("classifies every row before sorting so malformed metadata cannot crash the list", async () => {
    const db = await database.open();
    const research = new MockResearchRepository(options);
    const now = "2026-12-17T12:00:00.000Z";
    const base = {
      workspaceId: options.workspaceId,
      createdBy: options.userId,
      entityType: "observation" as const,
      entityId: evolutionRef.id,
      entityRef: evolutionRef,
      type: "hypothesis" as const,
      content: richDoc(`Valid content ${RAW_CANARY}`),
      title: `Visible ${RAW_CANARY}`,
      version: 1,
      createdAt: now,
    };

    const tieA = "30000000-0000-4000-8000-00000000000a";
    const tieB = "30000000-0000-4000-8000-00000000000b";
    const newestId = "30000000-0000-4000-8000-00000000000c";
    const unsupportedId = "30000000-0000-4000-8000-00000000000d";
    const nullTimestampId = "30000000-0000-4000-8000-00000000000e";
    const missingTimestampId = "30000000-0000-4000-8000-00000000000f";
    const badVersionId = "30000000-0000-4000-8000-000000000010";
    const badTitleId = "30000000-0000-4000-8000-000000000011";
    const invalidId = "not-a-valid-uuid";

    const validRecords: ResearchEntryRecord[] = [
      {
        ...base,
        id: tieB,
        title: "Tie B",
        content: richDoc("Tie B body"),
        updatedAt: "2026-12-17T12:05:00.000Z",
      },
      {
        ...base,
        id: tieA,
        title: "Tie A",
        content: richDoc("Tie A body"),
        updatedAt: "2026-12-17T12:05:00.000Z",
      },
      {
        ...base,
        id: newestId,
        title: "Newest valid",
        content: richDoc("Newest body"),
        updatedAt: "2026-12-17T12:10:00.000Z",
      },
    ];
    const malformedRecords = [
      {
        ...base,
        id: unsupportedId,
        title: `Unsupported ${RAW_CANARY}`,
        content: {
          schemaVersion: 99,
          doc: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: RAW_CANARY }],
              },
            ],
          },
        },
        updatedAt: "2026-12-17T12:20:00.000Z",
      },
      {
        ...base,
        id: nullTimestampId,
        title: `Null timestamp ${RAW_CANARY}`,
        content: richDoc(`Null timestamp content ${RAW_CANARY}`),
        updatedAt: null,
      },
      {
        ...base,
        id: missingTimestampId,
        title: `Missing timestamp ${RAW_CANARY}`,
        content: richDoc(`Missing timestamp content ${RAW_CANARY}`),
      },
      {
        ...base,
        id: badVersionId,
        title: `Bad version ${RAW_CANARY}`,
        content: richDoc(`Bad version content ${RAW_CANARY}`),
        version: 0,
        updatedAt: "2026-12-17T12:00:00.000Z",
      },
      {
        ...base,
        id: badTitleId,
        title: 42,
        content: richDoc(`Bad title content ${RAW_CANARY}`),
        updatedAt: "2026-12-17T12:00:00.000Z",
      },
      {
        ...base,
        id: invalidId,
        title: `Invalid id ${RAW_CANARY}`,
        content: richDoc(`Invalid id content ${RAW_CANARY}`),
        updatedAt: "2026-12-17T12:00:00.000Z",
      },
    ];

    for (const record of [...validRecords, ...malformedRecords]) {
      await db.put(
        "researchEntries",
        record as unknown as ResearchEntryRecord,
      );
    }

    const result = await research.listEntriesWithStatus(evolutionRef);
    expect(result.entries.map((entry) => entry.id)).toEqual([
      newestId,
      tieA,
      tieB,
    ]);
    expect(result.entries.map((entry) => entry.title)).not.toContain(
      STAGE2_CANARY,
    );
    expect(result.unavailable.map((item) => item.id)).toEqual([
      badTitleId,
      badVersionId,
      missingTimestampId,
      nullTimestampId,
      unsupportedId,
    ].sort((a, b) => a.localeCompare(b)));
    expect(
      result.unavailable.find((item) => item.id === unsupportedId)?.reason,
    ).toBe("unsupported_document");
    for (const id of [
      nullTimestampId,
      missingTimestampId,
      badVersionId,
      badTitleId,
    ]) {
      expect(result.unavailable.find((item) => item.id === id)?.reason).toBe(
        "invalid_record",
      );
    }
    const safeJson = JSON.stringify(result.unavailable);
    expect(safeJson).not.toContain(RAW_CANARY);
    expect(safeJson).not.toContain("Private");
    expect(result.entries.some((entry) => entry.id === invalidId)).toBe(false);
    expect(result.unavailable.some((item) => item.id === invalidId)).toBe(false);

    const listOnly = await research.listEntries(evolutionRef);
    expect(listOnly.map((entry) => entry.id)).toEqual([
      newestId,
      tieA,
      tieB,
    ]);

    for (const record of malformedRecords) {
      const stored = await db.get("researchEntries", record.id);
      expect(stored).toEqual(record);
    }
  });
});

describe("FE-04-R2 adjacent source concurrency audit", () => {
  it("does not allow a stale source update to resurrect an unlinked source", async () => {
    const sources = new MockSourceRepository(options);
    const created = await sources.createManualSource(lightRef, {
      title: "R2 unlink race source",
      url: "https://example.org/r2-source",
      authors: [],
      publisher: null,
      publishedAt: null,
      retrievedAt: null,
      sourceType: "manual",
      snippet: null,
      citationKey: null,
    });
    await sources.unlinkManualSource(created.linkKey);

    await expect(
      sources.updateManualSource(created.linkKey, {
        title: "Stale update after unlink",
        url: "https://example.org/r2-stale",
        authors: [],
        publisher: null,
        publishedAt: null,
        retrievedAt: null,
        sourceType: "manual",
        snippet: null,
        citationKey: null,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });

    const db = await database.open();
    expect(await db.get("sources", created.id)).toBeUndefined();
    expect(await db.get("sourceLinks", created.linkKey)).toBeUndefined();
  });
});
