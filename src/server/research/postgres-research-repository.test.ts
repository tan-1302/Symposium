import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { SymposiumError } from "@/domain/contracts";

import { PostgresResearchRepository } from "./postgres-research-repository";

const WORKSPACE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OBSERVATION_REF = {
  type: "observation" as const,
  id: "10000000-0000-4000-8000-000000000001",
};

const VALID_DOC = { schemaVersion: 1, doc: { type: "doc", content: [] } };

function entry(id: string, updatedAt: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    entityRef: OBSERVATION_REF,
    type: "hypothesis",
    content: VALID_DOC,
    version: 1,
    createdAt: "2026-12-17T09:00:00Z",
    updatedAt,
    ...overrides,
  };
}

type RpcResponse = { data: unknown; error: unknown };

function stubSupabase(response: RpcResponse | RpcResponse[]) {
  const calls: Array<{ schema: string; fn: string; args: Record<string, unknown> }> = [];
  const queue = Array.isArray(response) ? [...response] : [response];
  const client = {
    schema: (schema: string) => ({
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ schema, fn, args });
        return queue.length > 1 ? queue.shift() : queue[0];
      },
    }),
  } as unknown as SupabaseClient;
  return { client, calls };
}

function repository(client: SupabaseClient) {
  return new PostgresResearchRepository({ supabase: client, workspaceId: WORKSPACE });
}

describe("PostgresResearchRepository.listEntriesWithStatus", () => {
  it("sorts valid entries and classifies malformed rows safely", async () => {
    const older = "70000000-0000-4000-8000-000000000001";
    const newer = "70000000-0000-4000-8000-000000000002";
    const tie = "70000000-0000-4000-8000-000000000003";
    const badDoc = "70000000-0000-4000-8000-000000000004";
    const badMeta = "70000000-0000-4000-8000-000000000005";
    const badId = "not-a-uuid";

    const { client, calls } = stubSupabase({
      data: [
        entry(older, "2026-12-17T10:00:00Z", { version: 2 }),
        entry(newer, "2026-12-17T11:00:00Z"),
        entry(tie, "2026-12-17T10:00:00Z"),
        {
          id: badDoc,
          entityRef: OBSERVATION_REF,
          type: "investigation",
          content: { schemaVersion: 1, doc: { type: "doc", content: "broken" } },
          version: 4,
        },
        entry(badMeta, "2026-12-17T12:00:00Z", { createdAt: "not-a-date" }),
        entry(badId, "2026-12-17T13:00:00Z"),
      ],
      error: null,
    });

    const result = await repository(client).listEntriesWithStatus(OBSERVATION_REF);

    expect(calls).toEqual([
      {
        schema: "research_api",
        fn: "list_research_entries",
        args: {
          p_workspace_id: WORKSPACE,
          p_entity_type: "observation",
          p_entity_id: OBSERVATION_REF.id,
        },
      },
    ]);
    // updatedAt desc, then id asc for equal timestamps.
    expect(result.entries.map((item) => item.id)).toEqual([newer, older, tie]);
    expect(result.unavailable).toHaveLength(2);
    expect(result.unavailable.map((item) => item.id)).toEqual([badDoc, badMeta]);

    const unsupported = result.unavailable[0]!;
    expect(unsupported).toMatchObject({
      id: badDoc,
      entityRef: OBSERVATION_REF,
      type: "investigation",
      version: 4,
      reason: "unsupported_document",
      message:
        "This research entry uses a document version or structure this workspace cannot safely display. Its original stored content was left unchanged.",
    });

    const invalid = result.unavailable[1]!;
    expect(invalid).toMatchObject({
      id: badMeta,
      entityRef: OBSERVATION_REF,
      type: "hypothesis",
      reason: "invalid_record",
      message: "This stored research entry could not be validated and was left unchanged in storage.",
    });
    // Raw content and parser details are never surfaced.
    expect(JSON.stringify(result)).not.toContain("broken");
  });

  it("falls back to the requested entity and null metadata for unusable descriptors", async () => {
    const id = "70000000-0000-4000-8000-000000000010";
    const { client } = stubSupabase({
      data: [
        {
          id,
          entityRef: { type: "connection", id: "20000000-0000-4000-8000-000000000001" },
          type: "unknown-type",
          content: "not-a-document",
          version: 0,
        },
      ],
      error: null,
    });

    const result = await repository(client).listEntriesWithStatus(OBSERVATION_REF);
    expect(result.entries).toEqual([]);
    expect(result.unavailable[0]).toMatchObject({
      id,
      entityRef: OBSERVATION_REF,
      type: null,
      version: null,
      reason: "invalid_record",
    });
  });

  it("lists only valid entries through listEntries", async () => {
    const ok = "70000000-0000-4000-8000-000000000020";
    const { client } = stubSupabase({
      data: [
        entry(ok, "2026-12-17T10:00:00Z"),
        { id: "70000000-0000-4000-8000-000000000021", content: null },
      ],
      error: null,
    });
    const entries = await repository(client).listEntries(OBSERVATION_REF);
    expect(entries.map((item) => item.id)).toEqual([ok]);
  });

  it("maps RPC errors and cancellation to typed SymposiumErrors", async () => {
    const { client } = stubSupabase({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });
    await expect(
      repository(client).listEntriesWithStatus(OBSERVATION_REF),
    ).rejects.toBeInstanceOf(SymposiumError);

    const controller = new AbortController();
    controller.abort();
    const { client: okClient, calls } = stubSupabase({ data: [], error: null });
    await expect(
      repository(okClient).listEntriesWithStatus(OBSERVATION_REF, controller.signal),
    ).rejects.toMatchObject({ code: "transient" });
    expect(calls).toEqual([]);
  });
});

describe("PostgresResearchRepository.resolveCreateEntry", () => {
  const KEY = "be04-resolve-0001";

  it("validates the idempotency key before calling the RPC", async () => {
    const { client, calls } = stubSupabase({ data: { status: "unused" }, error: null });
    await expect(repository(client).resolveCreateEntry("short")).rejects.toMatchObject({
      code: "validation",
    });
    expect(calls).toEqual([]);
  });

  it("returns unused, missing and created resolutions", async () => {
    const id = "70000000-0000-4000-8000-000000000030";
    const created = entry(id, "2026-12-17T10:00:00Z");

    const unused = await repository(
      stubSupabase({ data: { status: "unused" }, error: null }).client,
    ).resolveCreateEntry(KEY);
    expect(unused).toEqual({ status: "unused" });

    const missing = await repository(
      stubSupabase({ data: { status: "missing", entryId: id }, error: null }).client,
    ).resolveCreateEntry(KEY);
    expect(missing).toEqual({ status: "missing", entryId: id });

    const { client, calls } = stubSupabase({
      data: { status: "created", entryId: id, entry: created },
      error: null,
    });
    const resolved = await repository(client).resolveCreateEntry(KEY);
    expect(resolved).toEqual({ status: "created", entry: created });
    expect(calls[0]).toEqual({
      schema: "research_api",
      fn: "resolve_research_creation",
      args: { p_workspace_id: WORKSPACE, p_idempotency_key: KEY },
    });
  });

  it("reports a committed but unreadable entry as unavailable", async () => {
    const id = "70000000-0000-4000-8000-000000000031";
    const { client } = stubSupabase({
      data: {
        status: "created",
        entryId: id,
        entry: { id, entityRef: OBSERVATION_REF, type: "hypothesis", content: null },
      },
      error: null,
    });
    const resolved = await repository(client).resolveCreateEntry(KEY);
    expect(resolved).toEqual({ status: "unavailable", entryId: id });
  });
});
