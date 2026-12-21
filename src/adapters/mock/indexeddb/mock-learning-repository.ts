import type { IDBPDatabase } from "idb";

import type { EntityRef, UUID } from "@/domain/contracts";
import { parseContract, SymposiumError } from "@/domain/contracts";
import {
  learningSchema,
  revisionSummarySchema,
  type Learning,
  type RevisionSummary,
  type SourceDTO,
} from "@/domain/research";

import type { LearningRepository } from "@/application/ports/learning-repository";
import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { toSourceDto } from "@/adapters/mock/indexeddb/mappers";
import type {
  ConnectionRecord,
  DemoDB,
  ObservationRecord,
  RevisionRecord,
} from "@/adapters/mock/indexeddb/schema";

export interface MockLearningRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly now?: () => string;
}

type EntityRecord = ObservationRecord | ConnectionRecord;

function revealKey(
  workspaceId: string,
  userId: string,
  ref: EntityRef,
  revisionId: string,
): string {
  return `${workspaceId}:${userId}:${ref.type}:${ref.id}:${revisionId}`;
}

export class MockLearningRepository implements LearningRepository {
  private readonly now: () => string;

  constructor(private readonly options: MockLearningRepositoryOptions) {
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return this.options.database.open();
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
    if (!revisionId) {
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

    const revision = await db.get("revisions", revisionId);
    if (
      !revision ||
      revision.workspaceId !== this.options.workspaceId ||
      revision.entityType !== ref.type ||
      revision.entityId !== ref.id
    ) {
      throw new SymposiumError("not_found", "Revision was not found.");
    }

    const revealed = Boolean(
      await db.get(
        "reveals",
        revealKey(
          this.options.workspaceId,
          this.options.userId,
          ref,
          revision.id,
        ),
      ),
    );

    const stage2 = !revision.stage2
      ? ({ state: "not_generated", revisionId: null } as const)
      : revealed
        ? {
            state: "revealed" as const,
            revisionId: revision.id,
            content: revision.stage2,
          }
        : { state: "locked" as const, revisionId: revision.id };

    return parseContract(
      learningSchema,
      {
        revisionId: revision.id,
        stage1: revision.stage1,
        stage2,
        sources: await this.sourcesForRevision(db, ref, revision, revealed),
      },
      "learning",
    );
  }

  private async sourcesForRevision(
    db: IDBPDatabase<DemoDB>,
    ref: EntityRef,
    revision: RevisionRecord,
    revealed: boolean,
  ): Promise<SourceDTO[]> {
    const links = (
      await db.getAllFromIndex("sourceLinks", "by-entity", [
        this.options.workspaceId,
        ref.type,
        ref.id,
      ])
    ).filter(
      (link) => link.revisionId === revision.id || link.revisionId === null,
    );

    const visible = revealed
      ? links
      : links.filter((link) => link.visibility === "pre_reveal");

    const sources: SourceDTO[] = [];
    const seen = new Set<string>();

    for (const link of visible) {
      if (seen.has(link.sourceId)) continue;
      const source = await db.get("sources", link.sourceId);
      if (!source || source.workspaceId !== this.options.workspaceId) continue;
      seen.add(link.sourceId);
      sources.push(toSourceDto(source, link));
    }

    return sources;
  }

  async getLearning(
    ref: EntityRef,
  ): Promise<Learning> {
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

  async reveal(
    ref: EntityRef,
    revisionId: UUID,
  ): Promise<Learning> {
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

    const key = revealKey(
      this.options.workspaceId,
      this.options.userId,
      ref,
      revision.id,
    );
    if (!(await db.get("reveals", key))) {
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

  async listRevisions(
    ref: EntityRef,
  ): Promise<RevisionSummary[]> {
    const db = await this.open();
    await this.entity(db, ref);
    const revisions = await db.getAllFromIndex("revisions", "by-entity", [
      this.options.workspaceId,
      ref.type,
      ref.id,
    ]);

    const summaries: RevisionSummary[] = [];

    for (const revision of revisions.sort(
      (a, b) => b.revisionNo - a.revisionNo,
    )) {
      const reveal = await db.get(
        "reveals",
        revealKey(
          this.options.workspaceId,
          this.options.userId,
          ref,
          revision.id,
        ),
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
              : reveal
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
