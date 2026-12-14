import type {
  EntityRef,
  MutationOptions,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import type {
  GraphProjection,
  GraphSnapshot,
  Connection,
  CreateConnectionInput,
  CreateObservationInput,
  Observation,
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
  UpdateResearchEntryInput,
} from "@/domain/research";

import type { GraphRepository } from "@/application/ports/graph-repository";
import type { LearningRepository } from "@/application/ports/learning-repository";
import type { ResearchRepository } from "@/application/ports/research-repository";

export interface KnowledgePorts {
  readonly graph: GraphRepository;
  readonly learning: LearningRepository;
  readonly research: ResearchRepository;
  readonly session: AppSession;
}

export interface PlaygroundData {
  readonly snapshot: GraphSnapshot;
  readonly projection: GraphProjection;
}

export interface KnowledgeServiceApi {
  readonly session: AppSession;
  getPlaygroundData(
    options?: GraphProjectionOptions & { signal?: AbortSignal },
  ): Promise<PlaygroundData>;
  getLearning(entityRef: EntityRef, signal?: AbortSignal): Promise<Learning>;
  reveal(
    entityRef: EntityRef,
    revisionId: string,
    signal?: AbortSignal,
  ): Promise<Learning>;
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
    options: GraphProjectionOptions & { signal?: AbortSignal } = {},
  ): Promise<PlaygroundData> {
    const { signal, ...projectionOptions } = options;
    const snapshot = await this.ports.graph.getGraph(
      { viewKey: "canvas" },
      signal,
    );

    return {
      snapshot,
      projection: buildGraphProjection(snapshot, projectionOptions),
    };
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
