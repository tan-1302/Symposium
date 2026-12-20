import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockSuggestionRepository } from "@/adapters/mock/indexeddb/mock-suggestion-repository";
import { richDocFromPlainText } from "@/domain/content";

const database = new DemoDatabase(`symposium-fe07-suggestions-${crypto.randomUUID()}`);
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
const RAW_CANARY = "PRIVATE_RAW_SENSORY_CANARY_FE07";

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

async function createLexicalSelfThought(
  graph: MockGraphRepository,
  suffix: string,
) {
  return graph.createObservation(
    {
      kind: "self-observation",
      title: `Sunset prism light ${suffix}`,
      safeSummary:
        "Amber light through wet glass made me think about optics and physics.",
      dimension: "physics",
      tags: ["optics", "perception"],
      rawContext: richDocFromPlainText(
        `A private raw reflection ${RAW_CANARY} ${STAGE2_CANARY} ${suffix}`,
      ),
    },
    { idempotencyKey: crypto.randomUUID() },
  );
}

describe("FE-07 deterministic simulated suggestions", () => {
  it("generates bounded safe lexical candidates only on explicit request", async () => {
    const graph = new MockGraphRepository(optionsA);
    const suggestions = new MockSuggestionRepository(optionsA);
    expect(await suggestions.listSuggestions()).toHaveLength(0);

    const thought = await createLexicalSelfThought(graph, "one");
    const generated = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id, limit: 5 },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(generated.length).toBeGreaterThan(0);
    expect(generated.length).toBeLessThanOrEqual(5);
    expect(generated.every((item) => item.state === "pending")).toBe(true);
    expect(generated.every((item) => item.provenance.source === "simulated-lexical-demo")).toBe(true);
    expect(generated.every((item) => item.proposedKind === "self-string")).toBe(true);
    expect(
      generated.every(
        (item) =>
          item.sourceObservationId === thought.id &&
          item.targetObservationId !== thought.id,
      ),
    ).toBe(true);

    // Includes a personal-to-formal bridge candidate from safe metadata.
    const formalBridge = generated.find((item) => {
      const candidate = item.targetObservationId;
      return (
        candidate === demoIds.observations.light ||
        candidate === demoIds.observations.music ||
        candidate === demoIds.observations.evolution
      );
    });
    expect(formalBridge).toBeTruthy();
    expect(formalBridge?.evidence.sharedTerms.length).toBeGreaterThan(0);

    // No private raw context, no Stage 2 canary and no raw research in suggestions.
    const serialized = JSON.stringify(await suggestions.listSuggestions());
    expect(serialized).not.toContain(RAW_CANARY);
    expect(serialized).not.toContain(STAGE2_CANARY);
  });

  it("never duplicates suggestions for an existing pair or accepted relationship", async () => {
    const graph = new MockGraphRepository(optionsA);
    const suggestions = new MockSuggestionRepository(optionsA);
    const thought = await createLexicalSelfThought(graph, "two");
    const first = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(first.length).toBeGreaterThan(0);
    const second = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(second).toHaveLength(0);
    const all = await suggestions.listSuggestions({ sourceObservationId: thought.id });
    expect(all).toHaveLength(first.length);
    // Generation alone never created any graph relationship.
    const snapshot = await graph.getGraph();
    expect(
      snapshot.relationships.some(
        (link) => link.kind === "self-string" && link.memberIds.includes(thought.id),
      ),
    ).toBe(false);
  });

  it("accepts once, creates exactly one canonical Self-String, and handles concurrent accepts idempotently", async () => {
    const graph = new MockGraphRepository(optionsA);
    const suggestions = new MockSuggestionRepository(optionsA);
    const thought = await createLexicalSelfThought(graph, "three");
    const generated = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id, limit: 1 },
      { idempotencyKey: crypto.randomUUID() },
    );
    const suggestion = generated[0]!;
    const before = await graph.getGraph();

    const [first, second] = await Promise.all([
      suggestions.acceptSuggestion(
        suggestion.id,
        {
          expectedVersion: suggestion.version,
          rationale: "My accepted personal rationale",
          title: "My bridge label",
          style: { tone: "strong", weight: 3, dash: "solid" },
        },
        { idempotencyKey: `suggestion.accept:${suggestion.id}` },
      ),
      suggestions.acceptSuggestion(
        suggestion.id,
        {
          expectedVersion: suggestion.version,
          rationale: "My accepted personal rationale",
          title: "My bridge label",
          style: { tone: "strong", weight: 3, dash: "solid" },
        },
        { idempotencyKey: `suggestion.accept:${suggestion.id}` },
      ),
    ]);
    expect(first.connection.id).toBe(second.connection.id);
    expect(first.suggestion.state).toBe("accepted");
    expect(first.connection.kind).toBe("self-string");
    if (first.connection.kind !== "self-string") throw new Error("expected self-string");
    expect(first.connection.memberIds).toEqual([
      thought.id,
      suggestion.targetObservationId,
    ]);
    expect(first.connection.rationale).toBe("My accepted personal rationale");
    expect(first.connection.title).toBe("My bridge label");
    expect(first.connection.style).toEqual({
      tone: "strong",
      weight: 3,
      dash: "solid",
    });

    const after = await graph.getGraph();
    expect(after.counts.relationships).toBe(before.counts.relationships + 1);
    const stored = await graph.getConnection(first.connection.id);
    expect(stored.kind).toBe("self-string");

    // Repeat acceptance after completion returns the same connection.
    const repeat = await suggestions.acceptSuggestion(
      suggestion.id,
      { expectedVersion: suggestion.version },
      { idempotencyKey: `suggestion.accept:${suggestion.id}` },
    );
    expect(repeat.connection.id).toBe(first.connection.id);
    expect((await graph.getGraph()).counts.relationships).toBe(before.counts.relationships + 1);
  });

  it("rejects without mutating graph data and refuses accepting a rejected suggestion", async () => {
    const graph = new MockGraphRepository(optionsA);
    const suggestions = new MockSuggestionRepository(optionsA);
    const thought = await createLexicalSelfThought(graph, "four");
    const generated = await suggestions.generateSuggestions(
      { sourceObservationId: thought.id, limit: 1 },
      { idempotencyKey: crypto.randomUUID() },
    );
    const suggestion = generated[0]!;
    const before = await graph.getGraph();

    const rejected = await suggestions.rejectSuggestion(suggestion.id, {
      expectedVersion: suggestion.version,
    });
    expect(rejected.state).toBe("rejected");
    expect(rejected.acceptedConnectionId).toBeNull();
    expect(((await graph.getGraph()).counts)).toEqual(before.counts);

    await expect(
      suggestions.acceptSuggestion(
        suggestion.id,
        { expectedVersion: rejected.version },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const rejectAgain = await suggestions.rejectSuggestion(suggestion.id, {
      expectedVersion: rejected.version,
    });
    expect(rejectAgain.version).toBe(rejected.version);
  });

  it("isolates suggestions and source observations by workspace", async () => {
    const graph = new MockGraphRepository(optionsA);
    const thought = await createLexicalSelfThought(graph, "five");
    const suggestionsA = new MockSuggestionRepository(optionsA);
    const generated = await suggestionsA.generateSuggestions(
      { sourceObservationId: thought.id, limit: 1 },
      { idempotencyKey: crypto.randomUUID() },
    );
    const suggestion = generated[0]!;

    const suggestionsB = new MockSuggestionRepository(optionsB);
    expect(await suggestionsB.listSuggestions()).toHaveLength(0);
    await expect(
      suggestionsB.generateSuggestions(
        { sourceObservationId: thought.id },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      suggestionsB.acceptSuggestion(
        suggestion.id,
        { expectedVersion: suggestion.version },
        { idempotencyKey: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      suggestionsB.rejectSuggestion(suggestion.id, {
        expectedVersion: suggestion.version,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
