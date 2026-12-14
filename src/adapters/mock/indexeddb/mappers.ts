import type { GraphLayout, GraphLinkDTO, GraphNodeDTO } from "@/domain/graph";
import {
  connectionSchema,
  graphLayoutSchema,
  graphLinkDtoSchema,
  graphNodeDtoSchema,
  observationSchema,
  type Connection,
  type Observation,
} from "@/domain/graph";
import { parseContract } from "@/domain/contracts";
import type { SourceDTO } from "@/domain/research";
import { sourceDtoSchema } from "@/domain/research";

import type {
  ConnectionRecord,
  LayoutPositionRecord,
  LayoutRecord,
  ObservationRecord,
  SourceLinkRecord,
  SourceRecord,
} from "@/adapters/mock/indexeddb/schema";

/** Strips storage-only fields and re-validates the browser-safe entity. */
export function toObservationEntity(record: ObservationRecord): Observation {
  const entity =
    record.kind === "self-observation"
      ? {
          id: record.id,
          version: record.version,
          kind: record.kind,
          origin: record.origin,
          title: record.title,
          safeSummary: record.safeSummary,
          dimension: record.dimension,
          tags: [...record.tags],
          status: record.status,
          activeRevisionId: record.activeRevisionId,
          rawContext: record.rawContext,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        }
      : {
          id: record.id,
          version: record.version,
          kind: record.kind,
          origin: record.origin,
          title: record.title,
          safeSummary: record.safeSummary,
          dimension: record.dimension,
          tags: [...record.tags],
          status: record.status,
          activeRevisionId: record.activeRevisionId,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        };

  return parseContract(observationSchema, entity, "observation");
}

export function toConnectionEntity(record: ConnectionRecord): Connection {
  const entity =
    record.kind === "self-string"
      ? {
          id: record.id,
          version: record.version,
          kind: record.kind,
          title: record.title,
          safeSummary: record.safeSummary,
          rationale: record.rationale,
          style: record.style,
          memberIds: [...record.memberIds],
          status: record.status,
          activeRevisionId: record.activeRevisionId,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        }
      : {
          id: record.id,
          version: record.version,
          kind: record.kind,
          title: record.title,
          safeSummary: record.safeSummary,
          memberIds: [...record.memberIds],
          status: record.status,
          activeRevisionId: record.activeRevisionId,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        };

  return parseContract(connectionSchema, entity, "connection");
}

export function toGraphNodeDto(
  record: ObservationRecord,
  linkCount: number,
): GraphNodeDTO {
  const entity = toObservationEntity(record);

  return parseContract(
    graphNodeDtoSchema,
    {
      id: entity.id,
      kind: entity.kind,
      origin: entity.origin,
      title: entity.title,
      safeSummary: entity.safeSummary,
      dimension: entity.dimension,
      tags: entity.tags,
      linkCount,
      status: entity.status,
    },
    "graph node",
  );
}

export function toGraphLinkDto(record: ConnectionRecord): GraphLinkDTO {
  const entity = toConnectionEntity(record);

  return parseContract(
    graphLinkDtoSchema,
    {
      id: entity.id,
      kind: entity.kind,
      title: entity.title,
      safeSummary: entity.safeSummary,
      memberIds: entity.memberIds,
      style: entity.kind === "self-string" ? entity.style : undefined,
      status: entity.status,
    },
    "graph relationship",
  );
}

export function toLayoutDto(
  record: LayoutRecord,
  positions: readonly LayoutPositionRecord[],
): GraphLayout {
  const positionMap: Record<string, { x: number; y: number; pinned?: boolean }> =
    {};

  for (const position of positions) {
    positionMap[position.observationId] = {
      x: position.x,
      y: position.y,
      pinned: position.pinned,
    };
  }

  return parseContract(
    graphLayoutSchema,
    {
      id: record.id,
      viewKey: record.viewKey,
      positions: positionMap,
      viewport: record.viewport,
      version: record.version,
      updatedAt: record.updatedAt,
    },
    "layout",
  );
}

export function toSourceDto(
  source: SourceRecord,
  link: SourceLinkRecord,
): SourceDTO {
  return parseContract(
    sourceDtoSchema,
    {
      id: source.id,
      title: source.title,
      url: source.url,
      authors: [...source.authors],
      publisher: source.publisher,
      publishedAt: source.publishedAt,
      retrievedAt: source.retrievedAt,
      sourceType: source.sourceType,
      snippet: source.snippet,
      visibility: link.visibility,
      citationKey: link.citationKey,
    },
    "source",
  );
}
