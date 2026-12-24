import type { IDBPDatabase } from "idb";

import type { EntityRef, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import {
  learningSchema,
  revisionSummarySchema,
  type Learning,
  type RevisionSummary,
} from "@/domain/research";

import type { LearningRepository } from "@/application/ports/learning-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import {
  isRevisionRevealed,
  projectAuthorizedRevision,
  readerFromDatabase,
  revealKey,
} from "@/adapters/mock/indexeddb/research-projection";
import type {
  ConnectionRecord,
  DemoDB,
  ObservationRecord,
} from "@/adapters/mock/indexeddb/schema";

export interface MockLearningRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly now?: () => string;
}

type EntityRecord = ObservationRecord | ConnectionRecord;

function emptyLearning(): Learning {
  return parseContract(
    learningSchema,
    {
      revisionId: null,
      stage1: null,
      stage2: { state: "not_generated", revisionId: null },
      sources: [],
    },
    "learning",
  );
}

export class MockLearningRepository implements LearningRepository {
  private readonly now: () => string;

  constructor(private readonly options: MockLearningRepositoryOptions) {
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, {
      userId: this.options.userId,
      workspaceId: this.options.workspaceId,
    });
  }

  private async entity(
    db: IDBPDatabase<DemoDB>,
    ref: EntityRef,
  ): Promise<EntityRecord> {
    const record =
      ref.type === "observation"
        ? await db.get("observations", ref.id)
        : await db.get("connections", ref.id);

    if (!record || record.workspaceId !== this.options.workspaceId) {
      throw new SymposiumError("not_found", "Entity was not found.");
    }

    return record as EntityRecord;
  }

  private async buildLearning(
    db: IDBPDatabase<DemoDB>,
    ref: EntityRef,
    revisionId: UUID | null,
  ): Promise<Learning> {
    if (!revisionId) return emptyLearning();

    const revision = await db.get("revisions", revisionId);
    if (
      !revision ||
      revision.workspaceId !== this.options.workspaceId ||
      revision.entityType !== ref.type ||
      revision.entityId !== ref.id
    ) {
      throw new SymposiumError("not_found", "Revision was not found.");
    }

    // Authoritative projection (shared with account export): never returns
    // Stage 2 content or post-reveal sources without an independent actor/
    // workspace/entity/revision reveal.
    const projection = await projectAuthorizedRevision(
      readerFromDatabase(db),
      {
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
      },
      ref,
      revision,
    );
    return projection.learning;
  }

  async getLearning(ref: EntityRef): Promise<Learning> {
    const db = await this.open();
    const entity = await this.entity(db, ref);
    return this.buildLearning(db, ref, entity.activeRevisionId);
  }

  async getRevisionLearning(
    ref: EntityRef,
    revisionId: UUID,
  ): Promise<Learning> {
    const db = await this.open();
    await this.entity(db, ref);
    return this.buildLearning(db, ref, revisionId);
  }

  async reveal(ref: EntityRef, revisionId: UUID): Promise<Learning> {
    const db = await this.open();
    await this.entity(db, ref);

    const revision = await db.get("revisions", revisionId);
    if (
      !revision ||
      revision.workspaceId !== this.options.workspaceId ||
      revision.entityType !== ref.type ||
      revision.entityId !== ref.id ||
      !revision.stage2
    ) {
      throw new SymposiumError(
        "not_found",
        "A revealable revision was not found.",
      );
    }

    const reader = readerFromDatabase(db);
    const alreadyRevealed = await isRevisionRevealed(
      reader,
      {
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
      },
      ref,
      revision.id,
    );
    if (!alreadyRevealed) {
      const key = revealKey(
        this.options.workspaceId,
        this.options.userId,
        ref,
        revision.id,
      );
      await db.put("reveals", {
        key,
        workspaceId: this.options.workspaceId,
        userId: this.options.userId,
        entityType: ref.type,
        entityId: ref.id,
        revisionId: revision.id,
        revealedAt: this.now(),
      });
    }

    return this.buildLearning(db, ref, revision.id);
  }

  async listRevisions(ref: EntityRef): Promise<RevisionSummary[]> {
    const db = await this.open();
    await this.entity(db, ref);
    const revisions = await db.getAllFromIndex("revisions", "by-entity", [
      this.options.workspaceId,
      ref.type,
      ref.id,
    ]);
    const reader = readerFromDatabase(db);

    const summaries: RevisionSummary[] = [];
    for (const revision of revisions.sort(
      (a, b) => b.revisionNo - a.revisionNo,
    )) {
      const revealed = await isRevisionRevealed(
        reader,
        {
          workspaceId: this.options.workspaceId,
          userId: this.options.userId,
        },
        ref,
        revision.id,
      );
      summaries.push(
        parseContract(
          revisionSummarySchema,
          {
            id: revision.id,
            revisionNo: revision.revisionNo,
            schemaVersion: revision.schemaVersion,
            createdAt: revision.createdAt,
            stage1Available: Boolean(revision.stage1),
            stage2State: !revision.stage2
              ? "none"
              : revealed
                ? "revealed"
                : "locked",
            ...(revision.provenance
              ? { provenance: revision.provenance }
              : {}),
            memberSnapshot:
              revision.memberSnapshot &&
              revision.memberSnapshot.memberIds.length >= 2
                ? revision.memberSnapshot
                : null,
          },
          "revision summary",
        ),
      );
    }
    return summaries;
  }
}
