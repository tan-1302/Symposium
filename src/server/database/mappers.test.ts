import { describe, expect, it } from "vitest";

import { SymposiumError } from "@/domain/contracts";
import { parseRichDoc } from "@/domain/content";
import {
  toConnection,
  toGraphLayout,
  toIsoDate,
  toLearning,
  toObservation,
  toResearchEntry,
  type ConnectionRow,
  type GraphLayoutRow,
  type ObservationRow,
  type ResearchEntryRow,
} from "@/server/database/mappers";

const WORKSPACE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "11111111-1111-4111-8111-111111111111";

function observationRow(overrides: Partial<ObservationRow> = {}): ObservationRow {
  return {
    id: "10000000-0000-4000-8000-000000000001",
    workspace_id: WORKSPACE,
    created_by: USER,
    kind: "standard",
    origin: "manual",
    title: "Light",
    safe_summary: "A safe summary",
    raw_context: null,
    dimension: "physics",
    tags: ["optics", "waves"],
    status: "ready",
    active_revision_id: null,
    version: 2,
    created_at: "2026-12-12T09:00:00+00:00",
    updated_at: "2026-12-12T10:30:00.25+00:00",
    ...overrides,
  };
}

function connectionRow(overrides: Partial<ConnectionRow> = {}): ConnectionRow {
  return {
    id: "30000000-0000-4000-8000-000000000001",
    workspace_id: WORKSPACE,
    created_by: USER,
    kind: "self_string",
    title: "Wave or particle",
    safe_summary: "A personal bridge",
    rationale: "Because the experiment decides",
    style: { tone: "normal", weight: 1, dash: "dashed" },
    status: "draft",
    active_revision_id: null,
    version: 1,
    created_at: "2026-12-12T09:00:00+00:00",
    updated_at: "2026-12-12T09:00:00+00:00",
    ...overrides,
  };
}

function researchRow(
  overrides: Partial<ResearchEntryRow> = {},
): ResearchEntryRow {
  return {
    id: "70000000-0000-4000-8000-000000000001",
    workspace_id: WORKSPACE,
    created_by: USER,
    observation_id: "10000000-0000-4000-8000-000000000001",
    connection_id: null,
    type: "hypothesis",
    title: "A hypothesis",
    safe_summary: "",
    content: {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "blockMath",
            attrs: { latex: "\\frac{d}{dx}x^2=2x" },
          },
        ],
      },
    },
    version: 1,
    created_at: "2026-12-12T09:00:00+00:00",
    updated_at: "2026-12-12T09:00:00+00:00",
    ...overrides,
  };
}

function layoutRow(overrides: Partial<GraphLayoutRow> = {}): GraphLayoutRow {
  return {
    id: "40000000-0000-4000-8000-000000000001",
    workspace_id: WORKSPACE,
    user_id: USER,
    view_key: "canvas",
    viewport: { x: 0, y: 0, zoom: 1 },
    version: 3,
    created_at: "2026-12-12T09:00:00+00:00",
    updated_at: "2026-12-12T09:00:00+00:00",
    ...overrides,
  };
}

describe("database to domain mapping", () => {
  it("maps a formal observation row to the C03 DTO", () => {
    const observation = toObservation(observationRow());

    expect(observation.kind).toBe("observation");
    expect(observation.origin).toBe("manual");
    expect(observation.createdAt).toBe("2026-12-12T09:00:00.000Z");
    expect(observation.updatedAt).toBe("2026-12-12T10:30:00.250Z");
    expect(observation).not.toHaveProperty("rawContext");
    expect(observation).not.toHaveProperty("workspace_id");
    expect(observation.tags).toEqual(["optics", "waves"]);
  });

  it("maps a self-observation and preserves its raw document exactly", () => {
    const rawContext = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "personal note" }],
          },
          { type: "blockMath", attrs: { latex: "c = \\lambda f" } },
        ],
      },
    });

    const observation = toObservation(
      observationRow({
        kind: "self_observation",
        origin: "self_observation",
        raw_context: rawContext as unknown as ObservationRow["raw_context"],
        status: "draft",
      }),
    );

    expect(observation.kind).toBe("self-observation");
    if (observation.kind !== "self-observation") throw new Error("unreachable");
    expect(observation.rawContext).toEqual(rawContext);
    expect(
      JSON.stringify(observation.rawContext).includes("c = \\\\lambda f"),
    ).toBe(true);
  });

  it("maps a Self-String with its ordered members and personal style", () => {
    const connection = toConnection(connectionRow(), [
      "10000000-0000-4000-8000-000000000011",
      "10000000-0000-4000-8000-000000000001",
    ]);

    expect(connection.kind).toBe("self-string");
    expect(connection.memberIds).toHaveLength(2);
    if (connection.kind !== "self-string") throw new Error("unreachable");
    expect(connection.rationale).toBe("Because the experiment decides");
    expect(connection.style).toEqual({
      tone: "normal",
      weight: 1,
      dash: "dashed",
    });
  });

  it("does not expose personal-only fields on a structured Connection", () => {
    const connection = toConnection(
      connectionRow({
        kind: "structured",
        title: "Shared wave mathematics",
        rationale: null,
        style: null,
      }),
      [
        "10000000-0000-4000-8000-000000000001",
        "10000000-0000-4000-8000-000000000002",
      ],
    );

    expect(connection.kind).toBe("connection");
    expect(connection).not.toHaveProperty("rationale");
    expect(connection).not.toHaveProperty("style");
  });

  it("maps and revalidates a personal research entry", () => {
    const entry = toResearchEntry(researchRow());

    expect(entry.entityRef).toEqual({
      type: "observation",
      id: "10000000-0000-4000-8000-000000000001",
    });
    expect(entry.title).toBe("A hypothesis");
    expect(entry.safeSummary).toBeUndefined();
    expect(JSON.stringify(entry.content)).toContain("\\frac{d}{dx}x^2=2x");
  });

  it("maps layout rows and their positions", () => {
    const layout = toGraphLayout(layoutRow(), [
      {
        workspace_id: WORKSPACE,
        layout_id: "40000000-0000-4000-8000-000000000001",
        observation_id: "10000000-0000-4000-8000-000000000001",
        x: 0,
        y: -240,
        pinned: true,
        updated_at: "2026-12-12T09:00:00+00:00",
      },
    ]);

    expect(layout.viewKey).toBe("canvas");
    expect(layout.version).toBe(3);
    expect(layout.positions["10000000-0000-4000-8000-000000000001"]).toEqual({
      x: 0,
      y: -240,
      pinned: true,
    });
  });

  it("normalizes database timestamps to ISO UTC with milliseconds", () => {
    expect(toIsoDate("2026-12-12T09:00:00+00:00")).toBe(
      "2026-12-12T09:00:00.000Z",
    );
    expect(toIsoDate("2026-12-12T11:00:00+02:00")).toBe(
      "2026-12-12T09:00:00.000Z",
    );
    expect(() => toIsoDate("not-a-date")).toThrowError(SymposiumError);
  });

  it("rejects a row whose status is outside the shared contract", () => {
    expect(() =>
      toObservation(
        observationRow({ status: "published" as ObservationRow["status"] }),
      ),
    ).toThrowError(SymposiumError);
  });

  it("accepts a locked learning projection and rejects one that leaks content", () => {
    const locked = {
      revisionId: "50000000-0000-4000-8000-000000000001",
      stage1: null,
      stage2: {
        state: "locked",
        revisionId: "50000000-0000-4000-8000-000000000001",
      },
      sources: [],
    };

    expect(toLearning(locked).stage2.state).toBe("locked");

    expect(() =>
      toLearning({
        ...locked,
        stage2: {
          ...locked.stage2,
          content: { schemaVersion: 1 },
        },
      }),
    ).toThrowError(/must not carry Stage 2 content/);

    expect(() =>
      toLearning({
        ...locked,
        stage2: { state: "revealed", revisionId: locked.revisionId },
      }),
    ).toThrowError(SymposiumError);
  });

  it("accepts a not_generated projection with a null stage2 revision", () => {
    const learning = toLearning({
      revisionId: null,
      stage1: null,
      stage2: { state: "not_generated", revisionId: null },
      sources: [],
    });

    expect(learning.revisionId).toBeNull();
    expect(learning.stage2).toEqual({
      state: "not_generated",
      revisionId: null,
    });
  });
});
