/**
 * Domain contracts for the Symposium knowledge graph.
 *
 * These types are deliberately independent of React Flow (or any renderer):
 * they describe knowledge entities, relationships, layouts and selections.
 * The Playground adapter maps them onto renderable nodes and edges, and a
 * Supabase-backed repository can later replace the synthetic one without
 * changing a single component.
 */

/* ---------------------------------------------------------------------------
   Vocabulary
   ------------------------------------------------------------------------- */

export const observationOrigins = [
  "manual",
  "ai_generated",
  "self_observation",
] as const;

export type ObservationOrigin = (typeof observationOrigins)[number];

export const knowledgeDimensions = [
  { value: "physics", label: "Physics" },
  { value: "mathematics", label: "Mathematics" },
  { value: "biology", label: "Biology" },
  { value: "computing", label: "Computing" },
  { value: "arts", label: "Arts" },
] as const;

export type KnowledgeDimension = (typeof knowledgeDimensions)[number]["value"];

export const observationKinds = ["observation", "self-observation"] as const;
export type ObservationKind = (typeof observationKinds)[number];

export const relationshipKinds = ["connection", "self-string"] as const;
export type RelationshipKind = (typeof relationshipKinds)[number];

/* ---------------------------------------------------------------------------
   Knowledge entities (nodes)
   ------------------------------------------------------------------------- */

interface KnowledgeEntityBase {
  readonly id: string;
  readonly title: string;
  /** Optional knowledge dimension; a self-observation may stay unclassified. */
  readonly dimension: KnowledgeDimension | null;
  readonly description: string;
  readonly tags: readonly string[];
  /** ISO-8601 timestamp. Synthetic data only in FE-02. */
  readonly createdAt: string;
}

/** Formal, independently investigable unit of knowledge. */
export interface Observation extends KnowledgeEntityBase {
  readonly kind: "observation";
  readonly origin: Exclude<ObservationOrigin, "self_observation">;
}

/** User-originated, unstructured personal knowledge entity. */
export interface SelfObservation extends KnowledgeEntityBase {
  readonly kind: "self-observation";
  readonly origin: "self_observation";
}

export type KnowledgeEntity = Observation | SelfObservation;

/* ---------------------------------------------------------------------------
   Relationships (edges)
   ------------------------------------------------------------------------- */

interface RelationshipBase {
  readonly id: string;
  readonly title: string;
  /**
   * Domain-level membership. The schema supports n-ary relationships even
   * though FE-02 renders them as pairwise edges.
   */
  readonly memberIds: readonly string[];
  readonly createdAt: string;
}

/** Structured, analytical relationship between two or more observations. */
export interface Connection extends RelationshipBase {
  readonly kind: "connection";
  readonly description: string;
}

/** Freeform personal link authored by the user. */
export interface SelfString extends RelationshipBase {
  readonly kind: "self-string";
  readonly rationale: string;
}

export type GraphRelationship = Connection | SelfString;

/* ---------------------------------------------------------------------------
   Layout, viewport and graph projection
   ------------------------------------------------------------------------- */

export interface GraphPosition {
  readonly x: number;
  readonly y: number;
}

export interface GraphViewport extends GraphPosition {
  readonly zoom: number;
}

export interface GraphLayout {
  readonly id: string;
  readonly positions: Readonly<Record<string, GraphPosition>>;
  readonly viewport: GraphViewport;
  readonly updatedAt: string;
}

/** Complete synthetic snapshot; replaceable by a server-backed repository. */
export interface GraphDataset {
  readonly observations: readonly Observation[];
  readonly selfObservations: readonly SelfObservation[];
  readonly connections: readonly Connection[];
  readonly selfStrings: readonly SelfString[];
  readonly layout: GraphLayout;
}

/**
 * Renderer-neutral node projection. The adapter turns these into React Flow
 * nodes; components never read the raw dataset for geometry.
 */
export interface GraphNode {
  readonly id: string;
  readonly entityId: string;
  readonly entityKind: ObservationKind;
  readonly title: string;
  readonly dimension: KnowledgeDimension | null;
  readonly dimensionLabel: string | null;
  readonly origin: ObservationOrigin;
  readonly summary: string;
  /** Number of relationships (of either kind) touching this entity. */
  readonly relationshipCount: number;
  readonly position: GraphPosition;
}

/**
 * Renderer-neutral edge projection. A multi-member relationship expands into
 * one pairwise edge per additional member, all sharing `relationshipId`.
 */
export interface GraphEdge {
  readonly id: string;
  readonly relationshipId: string;
  readonly relationshipKind: RelationshipKind;
  readonly source: string;
  readonly target: string;
  readonly label: string;
  /** Personal strings render curved; analytical connections render stepped. */
  readonly curved: boolean;
}

export interface GraphProjection {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
}

/* ---------------------------------------------------------------------------
   Selection
   ------------------------------------------------------------------------- */

export type GraphSelection =
  | {
      readonly type: "node";
      readonly entityId: string;
      readonly entityKind: ObservationKind;
    }
  | {
      readonly type: "edge";
      readonly relationshipId: string;
      readonly relationshipKind: RelationshipKind;
    };

/* ---------------------------------------------------------------------------
   Labels and guards
   ------------------------------------------------------------------------- */

export function getDimensionLabel(
  dimension: KnowledgeDimension | null,
): string | null {
  if (dimension === null) return null;

  return (
    knowledgeDimensions.find((item) => item.value === dimension)?.label ??
    dimension
  );
}

export function getObservationKindLabel(kind: ObservationKind): string {
  return kind === "observation" ? "Observation" : "Self-Observation";
}

export function getRelationshipKindLabel(kind: RelationshipKind): string {
  return kind === "connection" ? "Connection" : "Self-String";
}

export function getOriginLabel(origin: ObservationOrigin): string {
  switch (origin) {
    case "manual":
      return "Manual";
    case "ai_generated":
      return "AI generated";
    case "self_observation":
      return "Self-observation";
  }
}

export function isKnowledgeEntity(
  value: KnowledgeEntity | GraphRelationship,
): value is KnowledgeEntity {
  return value.kind === "observation" || value.kind === "self-observation";
}

export function isGraphRelationship(
  value: KnowledgeEntity | GraphRelationship,
): value is GraphRelationship {
  return value.kind === "connection" || value.kind === "self-string";
}
