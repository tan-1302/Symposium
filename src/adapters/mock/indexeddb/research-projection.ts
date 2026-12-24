import type { IDBPDatabase } from "idb";
import { z } from "zod";

import {
  parseContract,
  SymposiumError,
  uuidSchema,
  type EntityRef,
  type UUID,
} from "@/domain/contracts";
import {
  learningSchema,
  sourceDtoSchema,
  sourceVisibilitySchema,
  type Learning,
  type SourceDTO,
  type Stage2Projection,
} from "@/domain/research";

import { toSourceDto } from "@/adapters/mock/indexeddb/mappers";
import type {
  DemoDB,
  RevealRecord,
  RevisionRecord,
  SourceLinkRecord,
  SourceRecord,
} from "@/adapters/mock/indexeddb/schema";

/**
 * Centralized authorized research projection shared by learning reads and
 * account export. It is the single source of truth for whether Stage 2
 * content and related sources are visible to an actor.
 */
export interface ResearchAccessScope {
  readonly workspaceId: UUID;
  readonly userId: UUID;
  /**
   * Export preference: when false, even revealed Stage 2 content and its
   * post-reveal sources are excluded from the exported projection. Learning
   * reads omit this flag (default true).
   */
  readonly allowRevealedStageTwo?: boolean;
}

export interface ResearchProjectionReader {
  get<T>(store: string, key: unknown): Promise<T | undefined>;
  getAllFromIndex<T>(
    store: string,
    index: string,
    query: unknown,
  ): Promise<T[]>;
}

export function readerFromDatabase(
  db: IDBPDatabase<DemoDB>,
): ResearchProjectionReader {
  return {
    get: async <T>(store: string, key: unknown) =>
      (await db.get(store as never, key as never)) as T | undefined,
    getAllFromIndex: async <T>(
      store: string,
      index: string,
      query: unknown,
    ) =>
      (await db.getAllFromIndex(
        store as never,
        index as never,
        query as never,
      )) as T[],
  };
}

export function readerFromTransaction(tx: {
  objectStore(name: string): {
    get(key: unknown): Promise<unknown>;
    index(name: string): { getAll(query?: unknown): Promise<unknown[]> };
  };
}): ResearchProjectionReader {
  return {
    get: async <T>(store: string, key: unknown) =>
      (await tx.objectStore(store).get(key)) as T | undefined,
    getAllFromIndex: async <T>(
      store: string,
      index: string,
      query: unknown,
    ) =>
      (await tx.objectStore(store).index(index).getAll(query)) as T[],
  };
}

export function revealKey(
  workspaceId: string,
  userId: string,
  ref: EntityRef,
  revisionId: string,
): string {
  return `${workspaceId}:${userId}:${ref.type}:${ref.id}:${revisionId}`;
}

const sourceRecordSchema = z
  .object({
    id: uuidSchema,
    workspaceId: uuidSchema,
    createdBy: uuidSchema,
    title: z.string(),
    url: z.string().nullable(),
    authors: z.array(z.string()),
    publisher: z.string().nullable(),
    publishedAt: z.string().nullable(),
    retrievedAt: z.string().nullable(),
    sourceType: z.enum(["web", "manual", "photo"]),
    snippet: z.string().nullable(),
  })
  .strict();

export const exportableSourceSchema = z
  .object({
    id: uuidSchema,
    title: z.string(),
    url: z.string().nullable(),
    authors: z.array(z.string()),
    publisher: z.string().nullable(),
    publishedAt: z.string().nullable(),
    retrievedAt: z.string().nullable(),
    sourceType: z.enum(["web", "manual", "photo"]),
    snippet: z.string().nullable(),
  })
  .strict();
export type ExportableSource = z.infer<typeof exportableSourceSchema>;

export function parseSourceRecordForWorkspace(
  value: unknown,
  workspaceId: UUID,
): SourceRecord | null {
  const parsed = sourceRecordSchema.safeParse(value);
  if (!parsed.success) return null;
  if (parsed.data.workspaceId !== workspaceId) return null;
  return parsed.data as SourceRecord;
}

export function toExportableSource(source: SourceRecord): ExportableSource | null {
  const parsed = exportableSourceSchema.safeParse({
    id: source.id,
    title: source.title,
    url: source.url,
    authors: [...source.authors],
    publisher: source.publisher,
    publishedAt: source.publishedAt,
    retrievedAt: source.retrievedAt,
    sourceType: source.sourceType,
    snippet: source.snippet,
  });
  return parsed.success ? parsed.data : null;
}

/**
 * A reveal record authorizes only the exact workspace/actor/entity/revision it
 * names. Anything malformed or mismatched is treated as not revealed.
 */
export function isValidRevealRecord(
  value: unknown,
  expected: {
    readonly workspaceId: UUID;
    readonly userId: UUID;
    readonly ref: EntityRef;
    readonly revisionId: UUID;
  },
): value is RevealRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<RevealRecord>;
  return (
    candidate.workspaceId === expected.workspaceId &&
    candidate.userId === expected.userId &&
    candidate.entityType === expected.ref.type &&
    candidate.entityId === expected.ref.id &&
    candidate.revisionId === expected.revisionId &&
    typeof candidate.revealedAt === "string" &&
    typeof candidate.key === "string"
  );
}

export async function isRevisionRevealed(
  reader: ResearchProjectionReader,
  scope: { readonly workspaceId: UUID; readonly userId: UUID },
  ref: EntityRef,
  revisionId: UUID,
): Promise<boolean> {
  const record = await reader.get<unknown>(
    "reveals",
    revealKey(scope.workspaceId, scope.userId, ref, revisionId),
  );
  return isValidRevealRecord(record, {
    workspaceId: scope.workspaceId,
    userId: scope.userId,
    ref,
    revisionId,
  });
}

/**
 * Authorizes one source link for a revision (or for unscoped manual links
 * when `revisionId` is null). Invalid/malformed visibility metadata always
 * fails closed. Post-reveal links are visible only when the link is tied to a
 * revision that is effectively revealed for this actor.
 */
export function normalizeAuthorizedSourceLink(
  raw: unknown,
  params: {
    readonly workspaceId: UUID;
    readonly entityRef: EntityRef;
    readonly revisionId: UUID | null;
    readonly effectiveRevealed: boolean;
  },
): SourceLinkRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const link = raw as Record<string, unknown>;
  if (link.workspaceId !== params.workspaceId) return null;
  if (
    link.entityType !== params.entityRef.type ||
    link.entityId !== params.entityRef.id
  ) {
    return null;
  }
  const visibility = sourceVisibilitySchema.safeParse(link.visibility);
  if (!visibility.success) return null;
  if (!uuidSchema.safeParse(link.sourceId).success) return null;
  if (
    link.revisionId !== null &&
    (typeof link.revisionId !== "string" ||
      !uuidSchema.safeParse(link.revisionId).success)
  ) {
    return null;
  }
  if (
    link.citationKey !== null &&
    (typeof link.citationKey !== "string" || link.citationKey.length > 256)
  ) {
    return null;
  }
  if (typeof link.key !== "string") return null;

  const linkRevisionId = link.revisionId as string | null;
  if (params.revisionId === null) {
    // Unscoped/manual link: only an explicit pre_reveal visibility can be
    // authorized without a revision to reveal.
    if (linkRevisionId !== null) return null;
    if (visibility.data !== "pre_reveal") return null;
    return link as unknown as SourceLinkRecord;
  }
  if (linkRevisionId !== null && linkRevisionId !== params.revisionId) {
    return null;
  }
  if (linkRevisionId === null) {
    // A revision view may show unscoped pre-reveal sources, but a post-reveal
    // unscoped link cannot be authorized by any revision reveal.
    return visibility.data === "pre_reveal"
      ? (link as unknown as SourceLinkRecord)
      : null;
  }
  if (visibility.data === "pre_reveal") {
    return link as unknown as SourceLinkRecord;
  }
  return params.effectiveRevealed
    ? (link as unknown as SourceLinkRecord)
    : null;
}

export interface AuthorizedRevisionProjection {
  readonly learning: Learning;
  readonly actualRevealed: boolean;
  readonly effectiveRevealed: boolean;
  readonly authorizedLinks: readonly SourceLinkRecord[];
  readonly authorizedSources: readonly SourceRecord[];
}

/**
 * Authoritative revision projection used by both LearningRepository and
 * export. It resolves the independent per-actor/per-entity-revision reveal,
 * applies the optional export preference, and returns only authorized sources.
 */
export async function projectAuthorizedRevision(
  reader: ResearchProjectionReader,
  scope: ResearchAccessScope,
  ref: EntityRef,
  revision: RevisionRecord,
): Promise<AuthorizedRevisionProjection> {
  if (
    revision.workspaceId !== scope.workspaceId ||
    revision.entityType !== ref.type ||
    revision.entityId !== ref.id
  ) {
    throw new SymposiumError("not_found", "Revision was not found.");
  }

  const actualRevealed = await isRevisionRevealed(
    reader,
    scope,
    ref,
    revision.id,
  );
  const effectiveRevealed =
    actualRevealed && scope.allowRevealedStageTwo !== false;

  const stage2: Stage2Projection = !revision.stage2
    ? { state: "not_generated", revisionId: null }
    : effectiveRevealed
      ? {
          state: "revealed",
          revisionId: revision.id,
          content: revision.stage2,
        }
      : { state: "locked", revisionId: revision.id };

  const rawLinks = await reader.getAllFromIndex<unknown>(
    "sourceLinks",
    "by-entity",
    [scope.workspaceId, ref.type, ref.id],
  );
  const authorizedLinks: SourceLinkRecord[] = [];
  const authorizedSources: SourceRecord[] = [];
  const seenSourceIds = new Set<string>();

  for (const rawLink of rawLinks) {
    const link = normalizeAuthorizedSourceLink(rawLink, {
      workspaceId: scope.workspaceId,
      entityRef: ref,
      revisionId: revision.id,
      effectiveRevealed,
    });
    if (!link) continue;
    if (!seenSourceIds.has(link.sourceId)) {
      const rawSource = await reader.get<unknown>("sources", link.sourceId);
      const source = parseSourceRecordForWorkspace(
        rawSource,
        scope.workspaceId,
      );
      if (!source) continue;
      // Validate the browser DTO now so malformed source metadata fails closed
      // before it can be returned by learning reads or exported.
      const linkDto = toSourceDto(source, link);
      const reparsed = sourceDtoSchema.safeParse(linkDto);
      if (!reparsed.success) continue;
      seenSourceIds.add(link.sourceId);
      authorizedSources.push(source);
      authorizedLinks.push(link);
    } else {
      authorizedLinks.push(link);
    }
  }

  const sources: SourceDTO[] = [];
  const seenDtoIds = new Set<string>();
  for (const source of authorizedSources) {
    const link = authorizedLinks.find((item) => item.sourceId === source.id);
    if (!link || seenDtoIds.has(source.id)) continue;
    seenDtoIds.add(source.id);
    sources.push(toSourceDto(source, link));
  }

  const learning = parseContract(
    learningSchema,
    {
      revisionId: revision.id,
      stage1: revision.stage1,
      stage2,
      sources,
    },
    "learning",
  );

  return {
    learning,
    actualRevealed,
    effectiveRevealed,
    authorizedLinks,
    authorizedSources,
  };
}

export function revisionKey(
  entityType: EntityRef["type"],
  entityId: UUID,
  revisionId: UUID,
): string {
  return `${entityType}:${entityId}:${revisionId}`;
}
