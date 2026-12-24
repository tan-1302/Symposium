"use client";

import { z } from "zod";

import { entityRefSchema, parseContract, uuidSchema } from "@/domain/contracts";
import { learningSchema, revisionSummarySchema } from "@/domain/research";
import type { LearningRepository } from "@/application/ports/learning-repository";
import type { HttpClient } from "@/adapters/http/http-client";

const revealBodySchema = z.object({ revisionId: uuidSchema }).strict();

export class HttpLearningRepository implements LearningRepository {
  constructor(private readonly client: HttpClient) {}

  private basePath(entityRef: {
    readonly type: "observation" | "connection";
    readonly id: string;
  }): string {
    const parsed = parseContract(entityRefSchema, entityRef, "entity ref");
    return `/learning/${parsed.type}/${encodeURIComponent(parsed.id)}`;
  }

  async getLearning(
    entityRef: { readonly type: "observation" | "connection"; readonly id: string },
    signal?: AbortSignal,
  ) {
    return this.client.get(
      this.basePath(entityRef),
      learningSchema,
      { signal },
    );
  }

  async getRevisionLearning(
    entityRef: { readonly type: "observation" | "connection"; readonly id: string },
    revisionId: string,
    signal?: AbortSignal,
  ) {
    const revision = parseContract(uuidSchema, revisionId, "revision id");
    return this.client.get(
      `${this.basePath(entityRef)}/revisions/${encodeURIComponent(revision)}`,
      learningSchema,
      { signal },
    );
  }

  async reveal(
    entityRef: { readonly type: "observation" | "connection"; readonly id: string },
    revisionId: string,
    signal?: AbortSignal,
  ) {
    const revision = parseContract(uuidSchema, revisionId, "revision id");
    return this.client.request(`${this.basePath(entityRef)}/reveal`, {
      method: "POST",
      body: { revisionId: revision },
      bodySchema: revealBodySchema,
      responseSchema: learningSchema,
      signal,
    });
  }

  async listRevisions(
    entityRef: { readonly type: "observation" | "connection"; readonly id: string },
    signal?: AbortSignal,
  ) {
    return this.client.get(
      `${this.basePath(entityRef)}/revisions`,
      z.array(revisionSummarySchema),
      { signal },
    );
  }
}
