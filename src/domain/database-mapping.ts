/**
 * C03 frontend-to-PostgreSQL vocabulary map.
 *
 * The database guide owns physical storage. These pure mappings are the shared
 * baseline BE-01 must use; they contain no client, SQL or credentials.
 */
import type { EntityStatus } from "@/domain/contracts";
import type {
  ObservationKind,
  ObservationOrigin,
  RelationshipKind,
} from "@/domain/graph";

export type DatabaseObservationKind = "standard" | "self_observation";
export type DatabaseConnectionKind = "structured" | "self_string";

export const databaseObservationKindByKind = {
  observation: "standard",
  "self-observation": "self_observation",
} as const satisfies Record<ObservationKind, DatabaseObservationKind>;

export const databaseConnectionKindByKind = {
  connection: "structured",
  "self-string": "self_string",
} as const satisfies Record<RelationshipKind, DatabaseConnectionKind>;

export const databaseObservationOriginByOrigin = {
  manual: "manual",
  ai_generated: "ai_generated",
  self_observation: "self_observation",
} as const satisfies Record<ObservationOrigin, ObservationOrigin>;

export const databaseStatusByStatus = {
  draft: "draft",
  ready: "ready",
  archived: "archived",
} as const satisfies Record<EntityStatus, EntityStatus>;

export function toDatabaseObservationKind(
  kind: ObservationKind,
): DatabaseObservationKind {
  return databaseObservationKindByKind[kind];
}

export function fromDatabaseObservationKind(
  value: DatabaseObservationKind,
): ObservationKind {
  return value === "standard" ? "observation" : "self-observation";
}

export function toDatabaseConnectionKind(
  kind: RelationshipKind,
): DatabaseConnectionKind {
  return databaseConnectionKindByKind[kind];
}

export function fromDatabaseConnectionKind(
  value: DatabaseConnectionKind,
): RelationshipKind {
  return value === "structured" ? "connection" : "self-string";
}

/**
 * Field-name map for adapters. Values are the planned snake_case columns;
 * no database client is imported here.
 */
export const observationFieldMap = {
  id: "id",
  workspaceId: "workspace_id",
  createdBy: "created_by",
  kind: "kind",
  origin: "origin",
  title: "title",
  safeSummary: "safe_summary",
  rawContext: "raw_context",
  dimension: "dimension",
  tags: "tags",
  status: "status",
  activeRevisionId: "active_revision_id",
  version: "version",
  createdAt: "created_at",
  updatedAt: "updated_at",
} as const;

export const connectionFieldMap = {
  id: "id",
  workspaceId: "workspace_id",
  createdBy: "created_by",
  kind: "kind",
  title: "title",
  safeSummary: "safe_summary",
  rationale: "rationale",
  style: "style",
  status: "status",
  activeRevisionId: "active_revision_id",
  version: "version",
  createdAt: "created_at",
  updatedAt: "updated_at",
  memberIds: "connection_members",
} as const;

export const layoutFieldMap = {
  id: "id",
  workspaceId: "workspace_id",
  userId: "user_id",
  viewKey: "view_key",
  viewport: "viewport",
  version: "version",
  updatedAt: "updated_at",
  positions: "graph_layout_positions",
} as const;

/** Join-table name behind the ordered `memberIds` array. */
export const connectionMemberTable = "connection_members";
