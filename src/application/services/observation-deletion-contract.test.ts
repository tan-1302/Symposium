import { describe, expect, it } from "vitest";

import { HttpGraphRepository } from "@/adapters/http/graph-repository";
import type { HttpClient } from "@/adapters/http/http-client";
import type {
  AttachmentRepository,
} from "@/application/ports/attachment-repository";
import type { GenerationRepository } from "@/application/ports/generation-repository";
import type { GraphManagementRepository } from "@/application/ports/graph-repository";
import type { LearningRepository } from "@/application/ports/learning-repository";
import type { ResearchRepository } from "@/application/ports/research-repository";
import type { SourceRepository } from "@/application/ports/source-repository";
import { KnowledgeService } from "@/application/services/knowledge-service";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { SymposiumError, type UUID } from "@/domain/contracts";

const SESSION = {
  userId: demoIds.userA,
  workspaceId: demoIds.workspaceA,
  role: "owner" as const,
  displayName: "Avery Chen",
  workspaceName: "Avery's private workspace",
};

function serviceWithGraph(graph: GraphManagementRepository): KnowledgeService {
  return new KnowledgeService({
    graph,
    learning: {} as LearningRepository,
    research: {} as ResearchRepository,
    sources: {} as SourceRepository,
    attachments: {} as AttachmentRepository,
    generation: {} as GenerationRepository,
    session: SESSION,
  });
}

describe("permanent observation deletion API-mode contract", () => {
  it("keeps the accepted HTTP graph adapter archive-only (no invented delete endpoint)", () => {
    const repo = new HttpGraphRepository({} as HttpClient);
    expect(
      typeof (repo as unknown as Record<string, unknown>).deleteObservation,
    ).toBe("undefined");
    expect(
      typeof (repo as unknown as Record<string, unknown>)
        .previewObservationDelete,
    ).toBe("undefined");
  });

  it("reports no observation deletion capability in API mode and fails closed", async () => {
    const httpRepo = new HttpGraphRepository({} as HttpClient);
    const service = serviceWithGraph(httpRepo);
    expect(service.permanentDeletion).toEqual({ observations: false });

    const observationId = "90000000-0000-4000-8000-000000000010" as UUID;
    const previewError = await service
      .previewObservationDelete(observationId)
      .catch((error: unknown) => error);
    expect(previewError).toBeInstanceOf(SymposiumError);
    expect(previewError).toMatchObject({ code: "unsupported" });
    expect((previewError as Error).message).toContain(
      "Permanent observation deletion is not supported",
    );

    const deleteError = await service
      .deleteObservation(observationId, { expectedVersion: 1 })
      .catch((error: unknown) => error);
    expect(deleteError).toBeInstanceOf(SymposiumError);
    expect(deleteError).toMatchObject({ code: "unsupported" });
    expect((deleteError as Error).message).toContain(
      "Permanent observation deletion is not supported",
    );
  });

  it("exposes deletion only when an adapter genuinely implements it", async () => {
    const calls: string[] = [];
    const graph = {
      previewObservationDelete: async (id: UUID) => {
        calls.push(`preview:${id}`);
        return {
          entityType: "observation" as const,
          entityId: id,
          kind: "observation" as const,
          title: "Synthetic",
          version: 2,
          affectedRelationships: [],
          counts: {
            affectedRelationships: 0,
            deletedResearchEntries: 0,
            deletedRevisions: 0,
            removedSourceLinks: 0,
            removedAttachments: 0,
            removedNoteLinks: 0,
            removedChecklistLinks: 0,
            removedCollectionLinks: 0,
            removedClusterMemberships: 0,
            removedLayoutPositions: 0,
            removedSuggestions: 0,
            activeGenerationJobs: 0,
          },
        };
      },
      deleteObservation: async (id: UUID, options: { expectedVersion: number }) => {
        calls.push(`delete:${id}:${options.expectedVersion}`);
        return {
          entityType: "observation" as const,
          entityId: id,
          deletedRelationshipIds: [],
        };
      },
    } as unknown as GraphManagementRepository;
    const service = serviceWithGraph(graph);
    expect(service.permanentDeletion).toEqual({ observations: true });
    const observationId = "90000000-0000-4000-8000-000000000011" as UUID;
    await service.previewObservationDelete(observationId);
    await service.deleteObservation(observationId, { expectedVersion: 2 });
    expect(calls).toEqual([
      `preview:${observationId}`,
      `delete:${observationId}:2`,
    ]);
  });
});
