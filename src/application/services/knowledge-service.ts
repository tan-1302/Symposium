import { SymposiumError } from "@/domain/contracts";
import type {
  EntityRef,
  MutationOptions,
  UUID,
  VersionedDeleteOptions,
} from "@/domain/contracts";
import type { ManualSourceDTO, ManualSourceInput } from "@/domain/sources";
import type {
  AttachmentDTO,
  AttachmentUploadIntentInput,
} from "@/domain/attachments";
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
  ObservationDeletePreview,
  ObservationDeleteResult,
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
  ResearchCreationResolution,
  ResearchEntry,
  ResearchEntryList,
  RevisionSummary,
  UpdateResearchEntryInput,
} from "@/domain/research";

import type { GraphManagementRepository } from "@/application/ports/graph-repository";
import type { GenerationRepository } from "@/application/ports/generation-repository";
import type { ClusterRepository } from "@/application/ports/cluster-repository";
import type {
  SuggestionFilter,
  SuggestionRepository,
} from "@/application/ports/suggestion-repository";
import type { LearningRepository } from "@/application/ports/learning-repository";
import type { ResearchRepository } from "@/application/ports/research-repository";
import type { SourceRepository } from "@/application/ports/source-repository";
import type {
  AttachmentContent,
  AttachmentRepository,
} from "@/application/ports/attachment-repository";
import type {
  AiAvailabilityDTO,
  CreateGenerationJobInput,
  GenerationJobDTO,
  GenerationJobFilter,
  RequestGenerationOptions,
} from "@/domain/generation";
import type { GenerationQuotaDTO } from "@/domain/quota";
import type {
  Cluster,
  ClusterDeleteResult,
  CreateClusterInput,
  UpdateClusterInput,
} from "@/domain/clusters";
import type {
  AcceptSuggestionInput,
  GenerateSuggestionsInput,
  RejectSuggestionInput,
  Suggestion,
  SuggestionAcceptance,
} from "@/domain/suggestions";

export interface KnowledgePorts {
  readonly graph: GraphManagementRepository;
  readonly learning: LearningRepository;
  readonly research: ResearchRepository;
  readonly sources: SourceRepository;
  readonly attachments: AttachmentRepository;
  readonly generation: GenerationRepository;
  readonly session: AppSession;
  /** FE-07 additive ports; API adapters supply them in the same composition. */
  readonly clusters?: ClusterRepository;
  readonly suggestions?: SuggestionRepository;
}

export interface PlaygroundData {
  readonly snapshot: GraphSnapshot;
  readonly projection: GraphProjection;
}

export interface PlaygroundDataOptions extends GraphProjectionOptions {
  readonly viewKey?: GraphViewKey;
  /** Opaque keyset continuation cursor scoped to workspace/actor/view. */
  readonly cursor?: string | null;
  /** Bounded page size; defaults to 50 and is capped at 100. */
  readonly limit?: number;
  readonly signal?: AbortSignal;
}

export interface KnowledgeServiceApi {
  readonly session: AppSession;
  /**
   * Whether the connected adapter supports genuine permanent observation
   * deletion. API mode stays false until the backend adds a delete RPC; the
   * UI never substitutes archive for deletion.
   */
  readonly permanentDeletion: { readonly observations: boolean };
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
  previewObservationDelete(
    id: string,
    signal?: AbortSignal,
  ): Promise<ObservationDeletePreview>;
  deleteObservation(
    id: string,
    options: VersionedDeleteOptions,
  ): Promise<ObservationDeleteResult>;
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
  getRevisionLearning(
    entityRef: EntityRef,
    revisionId: UUID,
    signal?: AbortSignal,
  ): Promise<Learning>;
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
  listResearchWithStatus(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntryList>;
  createResearch(
    input: CreateResearchEntryInput,
    options?: Partial<MutationOptions>,
  ): Promise<ResearchEntry>;
  resolveResearchCreation(
    idempotencyKey: string,
  ): Promise<ResearchCreationResolution>;
  updateResearch(
    id: string,
    input: UpdateResearchEntryInput,
    signal?: AbortSignal,
  ): Promise<ResearchEntry>;
  deleteResearch(
    id: string,
    options: VersionedDeleteOptions,
  ): Promise<void>;
  listManualSources(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ManualSourceDTO[]>;
  createManualSource(
    entityRef: EntityRef,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO>;
  updateManualSource(
    linkKey: string,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO>;
  unlinkManualSource(linkKey: string): Promise<void>;
  listAttachments(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<AttachmentDTO[]>;
  createAttachmentIntent(
    input: AttachmentUploadIntentInput,
  ): Promise<AttachmentDTO>;
  finalizeAttachment(
    id: UUID,
    entityRef: EntityRef,
    blob: Blob,
  ): Promise<AttachmentDTO>;
  failAttachment(id: UUID, entityRef: EntityRef): Promise<void>;
  readAttachment(id: UUID, entityRef: EntityRef): Promise<AttachmentContent>;
  removeAttachment(id: UUID, entityRef: EntityRef): Promise<void>;
  createObservation(
    input: CreateObservationInput,
    options?: Partial<MutationOptions>,
  ): Promise<Observation>;
  createConnection(
    input: CreateConnectionInput,
    options?: Partial<MutationOptions>,
  ): Promise<Connection>;
  requestGeneration(
    input: CreateGenerationJobInput,
    options?: RequestGenerationOptions,
  ): Promise<GenerationJobDTO>;
  getGenerationJob(
    jobId: UUID,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO>;
  listGenerationJobs(
    filter?: GenerationJobFilter,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO[]>;
  cancelGenerationJob(
    jobId: UUID,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO>;
  retryGenerationJob(
    jobId: UUID,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO>;
  getGenerationQuota(signal?: AbortSignal): Promise<GenerationQuotaDTO>;
  getGenerationAvailability(signal?: AbortSignal): Promise<AiAvailabilityDTO>;
  listClusters(signal?: AbortSignal): Promise<Cluster[]>;
  createCluster(
    input: CreateClusterInput,
    options?: Partial<MutationOptions>,
  ): Promise<Cluster>;
  updateCluster(
    id: string,
    input: UpdateClusterInput,
    signal?: AbortSignal,
  ): Promise<Cluster>;
  deleteCluster(
    id: string,
    options: VersionedDeleteOptions,
  ): Promise<ClusterDeleteResult>;
  listSuggestions(
    filter?: SuggestionFilter,
    signal?: AbortSignal,
  ): Promise<Suggestion[]>;
  generateSuggestions(
    input: GenerateSuggestionsInput,
    options?: Partial<MutationOptions>,
  ): Promise<Suggestion[]>;
  acceptSuggestion(
    id: string,
    input: AcceptSuggestionInput,
    options?: Partial<MutationOptions>,
  ): Promise<SuggestionAcceptance>;
  rejectSuggestion(
    id: string,
    input: RejectSuggestionInput,
    signal?: AbortSignal,
  ): Promise<Suggestion>;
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
      cursor,
      limit,
      ...projectionOptions
    } = options;
    const snapshot = await this.ports.graph.getGraph(
      { viewKey, cursor, limit },
      signal,
    );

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

  get permanentDeletion(): { readonly observations: boolean } {
    return {
      observations: typeof this.ports.graph.deleteObservation === "function",
    };
  }

  async previewObservationDelete(
    id: string,
    signal?: AbortSignal,
  ): Promise<ObservationDeletePreview> {
    if (!this.ports.graph.previewObservationDelete) {
      throw new SymposiumError(
        "unsupported",
        "Permanent observation deletion is not supported by the connected API backend. Use Archive to keep a recoverable copy.",
      );
    }
    return this.ports.graph.previewObservationDelete(id, signal);
  }

  async deleteObservation(
    id: string,
    options: VersionedDeleteOptions,
  ): Promise<ObservationDeleteResult> {
    if (!this.ports.graph.deleteObservation) {
      throw new SymposiumError(
        "unsupported",
        "Permanent observation deletion is not supported by the connected API backend. Use Archive to keep a recoverable copy.",
      );
    }
    return this.ports.graph.deleteObservation(id, options);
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

  async getRevisionLearning(
    entityRef: EntityRef,
    revisionId: UUID,
    signal?: AbortSignal,
  ): Promise<Learning> {
    return this.ports.learning.getRevisionLearning(entityRef, revisionId, signal);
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

  async listResearchWithStatus(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ResearchEntryList> {
    return this.ports.research.listEntriesWithStatus(entityRef, signal);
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

  async resolveResearchCreation(
    idempotencyKey: string,
  ): Promise<ResearchCreationResolution> {
    return this.ports.research.resolveCreateEntry(idempotencyKey);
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

  async listManualSources(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ManualSourceDTO[]> {
    return this.ports.sources.listManualSources(entityRef, signal);
  }

  async createManualSource(
    entityRef: EntityRef,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO> {
    return this.ports.sources.createManualSource(entityRef, input);
  }

  async updateManualSource(
    linkKey: string,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO> {
    return this.ports.sources.updateManualSource(linkKey, input);
  }

  async unlinkManualSource(linkKey: string): Promise<void> {
    return this.ports.sources.unlinkManualSource(linkKey);
  }

  async listAttachments(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<AttachmentDTO[]> {
    return this.ports.attachments.listAttachments(entityRef, signal);
  }

  async createAttachmentIntent(
    input: AttachmentUploadIntentInput,
  ): Promise<AttachmentDTO> {
    return this.ports.attachments.createUploadIntent(input);
  }

  async finalizeAttachment(
    id: UUID,
    entityRef: EntityRef,
    blob: Blob,
  ): Promise<AttachmentDTO> {
    return this.ports.attachments.finalizeUpload(id, entityRef, blob);
  }

  async failAttachment(id: UUID, entityRef: EntityRef): Promise<void> {
    return this.ports.attachments.failUpload(id, entityRef);
  }

  async readAttachment(
    id: UUID,
    entityRef: EntityRef,
  ): Promise<AttachmentContent> {
    return this.ports.attachments.readAttachment(id, entityRef);
  }

  async removeAttachment(id: UUID, entityRef: EntityRef): Promise<void> {
    return this.ports.attachments.removeAttachment(id, entityRef);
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

  async requestGeneration(
    input: CreateGenerationJobInput,
    options: RequestGenerationOptions = {},
  ): Promise<GenerationJobDTO> {
    return this.ports.generation.createJob(input, {
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      signal: options.signal,
    });
  }

  async getGenerationJob(
    jobId: UUID,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO> {
    return this.ports.generation.getJob(jobId, signal);
  }

  async listGenerationJobs(
    filter: GenerationJobFilter = {},
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO[]> {
    return this.ports.generation.listJobs(filter, signal);
  }

  async cancelGenerationJob(
    jobId: UUID,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO> {
    return this.ports.generation.cancelJob(jobId, signal);
  }

  async retryGenerationJob(
    jobId: UUID,
    signal?: AbortSignal,
  ): Promise<GenerationJobDTO> {
    return this.ports.generation.retryJob(jobId, signal);
  }

  async getGenerationQuota(
    signal?: AbortSignal,
  ): Promise<GenerationQuotaDTO> {
    return this.ports.generation.getQuota(signal);
  }

  async getGenerationAvailability(
    signal?: AbortSignal,
  ): Promise<AiAvailabilityDTO> {
    if (!this.ports.generation.getAvailability) {
      throw new SymposiumError(
        "unsupported",
        "AI availability is not available in this adapter.",
      );
    }
    return this.ports.generation.getAvailability(signal);
  }

  private requireClusters(): ClusterRepository {
    if (!this.ports.clusters) {
      throw new SymposiumError(
        "unsupported",
        "Graph clusters are not available in this adapter.",
      );
    }
    return this.ports.clusters;
  }

  private requireSuggestions(): SuggestionRepository {
    if (!this.ports.suggestions) {
      throw new SymposiumError(
        "unsupported",
        "Relationship suggestions are not available in this adapter.",
      );
    }
    return this.ports.suggestions;
  }

  async listClusters(signal?: AbortSignal): Promise<Cluster[]> {
    return this.requireClusters().listClusters(signal);
  }

  async createCluster(
    input: CreateClusterInput,
    options: Partial<MutationOptions> = {},
  ): Promise<Cluster> {
    return this.requireClusters().createCluster(input, {
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      signal: options.signal,
    });
  }

  async updateCluster(
    id: string,
    input: UpdateClusterInput,
    signal?: AbortSignal,
  ): Promise<Cluster> {
    return this.requireClusters().updateCluster(id, input, signal);
  }

  async deleteCluster(
    id: string,
    options: VersionedDeleteOptions,
  ): Promise<ClusterDeleteResult> {
    return this.requireClusters().deleteCluster(id, options);
  }

  async listSuggestions(
    filter: SuggestionFilter = {},
    signal?: AbortSignal,
  ): Promise<Suggestion[]> {
    return this.requireSuggestions().listSuggestions(filter, signal);
  }

  async generateSuggestions(
    input: GenerateSuggestionsInput,
    options: Partial<MutationOptions> = {},
  ): Promise<Suggestion[]> {
    return this.requireSuggestions().generateSuggestions(input, {
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
      signal: options.signal,
    });
  }

  async acceptSuggestion(
    id: string,
    input: AcceptSuggestionInput,
    options: Partial<MutationOptions> = {},
  ): Promise<SuggestionAcceptance> {
    return this.requireSuggestions().acceptSuggestion(id, input, {
      idempotencyKey:
        options.idempotencyKey ?? `suggestion.accept:${id}`,
      signal: options.signal,
    });
  }

  async rejectSuggestion(
    id: string,
    input: RejectSuggestionInput,
    signal?: AbortSignal,
  ): Promise<Suggestion> {
    return this.requireSuggestions().rejectSuggestion(id, input, signal);
  }
}
