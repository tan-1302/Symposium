import type {
  EntityRef,
  MutationOptions,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import type {
  ArchivePreview,
  ArchiveResult,
  GraphLayout,
  GraphProjection,
  GraphSnapshot,
  GraphViewKey,
  Connection,
  CreateConnectionInput,
  CreateObservationInput,
  KnowledgeSearchQuery,
  KnowledgeSearchResult,
  LayoutPatchInput,
  Observation,
  UpdateConnectionInput,
  UpdateObservationInput,
} from "@/domain/graph";
import {
  buildGraphProjection,
  type GraphProjectionOptions,
} from "@/domain/graph-projection";
import type { AppSession } from "@/domain/identity";
import type {
  CreateResearchEntryInput,
  Learning,
  ResearchEntry,
  RevisionSummary,
  UpdateResearchEntryInput,
} from "@/domain/research";

import type { GraphManagementRepository } from "@/application/ports/graph-repository";
import type { LearningRepository } from "@/application/ports/learning-repository";
import type { ResearchRepository } from "@/application/ports/research-repository";

export interface KnowledgePorts {
  readonly graph: GraphManagementRepository;
  readonly learning: LearningRepository;
  readonly research: ResearchRepository;
  readonly session: AppSession;
}

export interface PlaygroundData {
  readonly snapshot: GraphSnapshot;
  readonly projection: GraphProjection;
}

export interface PlaygroundDataOptions extends GraphProjectionOptions {
  readonly viewKey?: GraphViewKey;
  readonly signal?: AbortSignal;
}

export interface KnowledgeServiceApi {
  readonly session: AppSession;
  getPlaygroundData(options?: PlaygroundDataOptions): Promise<PlaygroundData>;
  getObservation(id: string, signal?: AbortSignal): Promise<Observation>;
  getConnection(id: string, signal?: AbortSignal): Promise<Connection>;
  updateObservation(
    id: string,
    input: UpdateObservationInput,
    signal?: AbortSignal,
  ): Promise<Observation>;
  updateConnection(
    id: string,
    input: UpdateConnectionInput,
    signal?: AbortSignal,
  ): Promise<Connection>;
  previewArchive(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ArchivePreview>;
  archive(
    entityRef: EntityRef,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult>;
  search(
    query: KnowledgeSearchQuery,
    signal?: AbortSignal,
  ): Promise<KnowledgeSearchResult[]>;
  getLayout(
    viewKey: GraphViewKey,
    signal?: AbortSignal,
  ): Promise<GraphLayout>;
  patchLayout(
    viewKey: GraphViewKey,
    input: LayoutPatchInput,
    signal?: AbortSignal,
  ): Promise<GraphLayout>;
  getLearning(entityRef: EntityRef, signal?: AbortSignal): Promise<Learning>;
  reveal(
    entityRef: EntityRef,
    revisionId: string,
    signal?: AbortSignal,
  ): Promise<Learning>;
  listRevisions(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<RevisionSummary[]>;
  listResearch(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntry[]>;
  createResearch(
    input: CreateResearchEntryInput,
    options?: Partial<MutationOptions>,
  ): Promise<ResearchEntry>;
  updateResearch(
    id: string,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry>;
  deleteResearch(
    id: string,
    options: VersionedDeleteOptions,
  ): Promise<void>;
  createObservation(
    input: CreateObservationInput,
    options?: Partial<MutationOptions>,
  ): Promise<Observation>;
  createConnection(
    input: CreateConnectionInput,
    options?: Partial<MutationOptions>,
  ): Promise<Connection>;
}

/**
 * Central application service for knowledge reads/writes. Presentation gets
 * safe DTOs and renderer-neutral projections; it never reaches a repository
 * or storage adapter directly.
 */
export class KnowledgeService implements KnowledgeServiceApi {
  readonly session: AppSession;

  constructor(private readonly ports: KnowledgePorts) {
    this.session = ports.session;
  }

  async getPlaygroundData(
    options: PlaygroundDataOptions = {},
  ): Promise<PlaygroundData> {
    const {
      signal,
      viewKey = "canvas",
      ...projectionOptions
    } = options;
    const snapshot = await this.ports.graph.getGraph({ viewKey }, signal);

    return {
      snapshot,
      projection: buildGraphProjection(snapshot, projectionOptions),
    };
  }

  async getObservation(
    id: string,
    signal?: AbortSignal,
  ): Promise<Observation> {
    return this.ports.graph.getObservation(id, signal);
  }

  async getConnection(
    id: string,
    signal?: AbortSignal,
  ): Promise<Connection> {
    return this.ports.graph.getConnection(id, signal);
  }

  async updateObservation(
    id: string,
    input: UpdateObservationInput,
    signal?: AbortSignal,
  ): Promise<Observation> {
    return this.ports.graph.updateObservation(id, input, signal);
  }

  async updateConnection(
    id: string,
    input: UpdateConnectionInput,
    signal?: AbortSignal,
  ): Promise<Connection> {
    return this.ports.graph.updateConnection(id, input, signal);
  }

  async previewArchive(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ArchivePreview> {
    return entityRef.type === "observation"
      ? this.ports.graph.previewObservationArchive(entityRef.id, signal)
      : this.ports.graph.previewConnectionArchive(entityRef.id, signal);
  }

  async archive(
    entityRef: EntityRef,
    options: VersionedDeleteOptions,
  ): Promise<ArchiveResult> {
    return entityRef.type === "observation"
      ? this.ports.graph.archiveObservation(entityRef.id, options)
      : this.ports.graph.archiveConnection(entityRef.id, options);
  }

  async search(
    query: KnowledgeSearchQuery,
    signal?: AbortSignal,
  ): Promise<KnowledgeSearchResult[]> {
    return this.ports.graph.search(query, signal);
  }

  async getLayout(viewKey: GraphViewKey, signal?: AbortSignal) {
    return this.ports.graph.getLayout(viewKey, signal);
  }

  async patchLayout(
    viewKey: GraphViewKey,
    input: LayoutPatchInput,
    signal?: AbortSignal,
  ) {
    return this.ports.graph.patchLayout(viewKey, input, signal);
  }

  async getLearning(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<Learning> {
    return this.ports.learning.getLearning(entityRef, signal);
  }

  async reveal(
    entityRef: EntityRef,
    revisionId: string,
    signal?: AbortSignal,
  ): Promise<Learning> {
    return this.ports.learning.reveal(entityRef, revisionId, signal);
  }

  async listRevisions(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<RevisionSummary[]> {
    return this.ports.learning.listRevisions(entityRef, signal);
  }

  async listResearch(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntry[]> {
    return this.ports.research.listEntries(entityRef, signal);
  }

  async createResearch(
    input: CreateResearchEntryInput,
    options: Partial<MutationOptions> = {},
  ): Promise<ResearchEntry> {
    return this.ports.research.createEntry(input, {
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      signal: options.signal,
    });
  }

  async updateResearch(
    id: string,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry> {
    return this.ports.research.updateEntry(id, input, signal);
  }

  async deleteResearch(
    id: string,
    options: VersionedDeleteOptions,
  ): Promise<void> {
    return this.ports.research.deleteEntry(id, options);
  }

  async createObservation(
    input: CreateObservationInput,
    options: Partial<MutationOptions> = {},
  ) {
    return this.ports.graph.createObservation(input, {
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      signal: options.signal,
    });
  }

  async createConnection(
    input: CreateConnectionInput,
    options: Partial<MutationOptions> = {},
  ) {
    return this.ports.graph.createConnection(input, {
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      signal: options.signal,
    });
  }
}
