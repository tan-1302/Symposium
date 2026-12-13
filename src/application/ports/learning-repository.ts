import type { EntityRef, UUID } from "@/domain/contracts";
import type { Learning, RevisionSummary } from "@/domain/research";

export interface LearningRepository {
  getLearning(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<Learning>;
  reveal(
    entityRef: EntityRef,
    revisionId: UUID,
    signal?: AbortSignal,
  ): Promise<Learning>;
  listRevisions(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<RevisionSummary[]>;
}
