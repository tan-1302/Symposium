/**
 * Explicit database-row → browser-DTO mappers (C03).
 *
 * These are server-only and deliberately hand-written: every field is mapped by
 * name, then validated with the shared Zod schema, so a column rename or a
 * projection regression fails here instead of reaching a component. No row is
 * ever spread into a response.
 *
 * The database vocabulary (`standard`, `self_observation`, `structured`,
 * `self_string`) is translated through the shared `src/domain/database-mapping.ts`
 * tables, never re-implemented here.
 */
import { isoDateSchema, parseContract, SymposiumError } from "@/domain/contracts";
import type { ISODate } from "@/domain/contracts";
import { parseRichDoc } from "@/domain/content";
import {
  connectionSchema,
  graphLayoutSchema,
  graphSnapshotSchema,
  observationSchema,
} from "@/domain/graph";
import type {
  Connection,
  GraphLayout,
  GraphSnapshot,
  Observation,
} from "@/domain/graph";
import {
  fromDatabaseConnectionKind,
  fromDatabaseObservationKind,
} from "@/domain/database-mapping";
import { learningSchema, researchEntrySchema } from "@/domain/research";
import type { Learning, ResearchEntry } from "@/domain/research";
import type { Database } from "@/server/database/types.generated";

type Tables = Database["public"]["Tables"];

export type ObservationRow = Tables["observations"]["Row"];
export type ConnectionRow = Tables["connections"]["Row"];
export type GraphLayoutRow = Tables["graph_layouts"]["Row"];
export type GraphLayoutPositionRow = Tables["graph_layout_positions"]["Row"];
export type ResearchEntryRow = Tables["research_entries"]["Row"];

/**
 * Postgres timestamptz arrives with an offset; the browser contract is ISO-8601
 * UTC with milliseconds (`...Z`). Normalizing here keeps every DTO comparable
 * and sortable without touching the display layer.
 */
export function toIsoDate(value: string): ISODate {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new SymposiumError("validation", "Invalid database timestamp.", {
      cause: value,
    });
  }
  return parseContract(isoDateSchema, parsed.toISOString(), "timestamp");
}

function baseVersioned(row: {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
}) {
  return {
    id: row.id,
    version: row.version,
    createdAt: toIsoDate(row.created_at),
    updatedAt: toIsoDate(row.updated_at),
  };
}

export function toObservation(row: ObservationRow): Observation {
  const base = {
    ...baseVersioned(row),
    title: row.title,
    safeSummary: row.safe_summary,
    dimension: row.dimension,
    tags: row.tags,
    status: row.status,
    activeRevisionId: row.active_revision_id,
  };

  if (row.kind === "self_observation") {
    return parseContract(
      observationSchema,
      {
        ...base,
        kind: "self-observation",
        origin: row.origin,
        rawContext:
          row.raw_context === null ? null : parseRichDoc(row.raw_context),
      },
      "self-observation",
    );
  }

  return parseContract(
    observationSchema,
    {
      ...base,
      kind: fromDatabaseObservationKind("standard"),
      origin: row.origin,
    },
    "observation",
  );
}

export function toConnection(
  row: ConnectionRow,
  memberIds: readonly string[],
): Connection {
  const base = {
    ...baseVersioned(row),
    safeSummary: row.safe_summary,
    memberIds,
    status: row.status,
    activeRevisionId: row.active_revision_id,
  };

  if (row.kind === "self_string") {
    return parseContract(
      connectionSchema,
      {
        ...base,
        kind: fromDatabaseConnectionKind("self_string"),
        title: row.title,
        rationale: row.rationale,
        style: row.style,
      },
      "self-string",
    );
  }

  return parseContract(
    connectionSchema,
    {
      ...base,
      kind: fromDatabaseConnectionKind("structured"),
      title: row.title,
    },
    "connection",
  );
}

export function toResearchEntry(row: ResearchEntryRow): ResearchEntry {
  const entityRef = row.observation_id
    ? { type: "observation" as const, id: row.observation_id }
    : { type: "connection" as const, id: row.connection_id as string };

  return parseContract(
    researchEntrySchema,
    {
      id: row.id,
      entityRef,
      type: row.type,
      content: parseRichDoc(row.content),
      version: row.version,
      createdAt: toIsoDate(row.created_at),
      updatedAt: toIsoDate(row.updated_at),
      title: row.title ?? undefined,
      safeSummary: row.safe_summary === "" ? undefined : row.safe_summary,
    },
    "research entry",
  );
}

export function toGraphLayout(
  row: GraphLayoutRow,
  positions: readonly GraphLayoutPositionRow[],
): GraphLayout {
  const mapped: Record<string, { x: number; y: number; pinned: boolean }> = {};
  for (const position of positions) {
    mapped[position.observation_id] = {
      x: position.x,
      y: position.y,
      pinned: position.pinned,
    };
  }

  return parseContract(
    graphLayoutSchema,
    {
      id: row.id,
      viewKey: row.view_key,
      positions: mapped,
      viewport: row.viewport,
      version: row.version,
      updatedAt: toIsoDate(row.updated_at),
    },
    "graph layout",
  );
}

/** Validates the safe graph projection produced by `api.get_graph_snapshot`. */
export function toGraphSnapshot(payload: unknown): GraphSnapshot {
  return parseContract(graphSnapshotSchema, payload, "graph snapshot");
}

/**
 * Validates the safe `Learning` projection. A locked Stage 2 is a security
 * invariant, so a payload that carries content while claiming to be locked is
 * rejected before it can be cached or rendered.
 */
export function toLearning(payload: unknown): Learning {
  const stage2 =
    payload && typeof payload === "object"
      ? (payload as { stage2?: { state?: unknown } }).stage2
      : undefined;

  if (
    stage2 &&
    typeof stage2 === "object" &&
    stage2.state === "locked" &&
    "content" in stage2
  ) {
    throw new SymposiumError(
      "validation",
      "A locked learning projection must not carry Stage 2 content.",
    );
  }

  return parseContract(learningSchema, payload, "learning");
}
