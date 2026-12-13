import type { EntityRef } from "@/domain/contracts";
import type {
  GraphProjection,
  GraphSnapshot,
  CreateObservationInput,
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

/**
 * Central application service for knowledge reads/writes. Presentation gets
 * safe DTOs and renderer-neutral projections; it never reaches a repository
 * or storage adapter directly.
 */
export class KnowledgeService {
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
    signal?: AbortSignal,
  ): Promise<ResearchEntry> {
    return this.ports.research.createEntry(input, signal);
  }

  async updateResearch(
    id: string,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry> {
    return this.ports.research.updateEntry(id, input, signal);
  }

  async createObservation(
    input: CreateObservationInput,
    signal?: AbortSignal,
  ) {
    return this.ports.graph.createObservation(input, signal);
  }
}
