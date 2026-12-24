"use client";

import { z } from "zod";

import {
  entityRefSchema,
  parseContract,
  SymposiumError,
  uuidSchema,
  versionedDeleteInputSchema,
} from "@/domain/contracts";
import {
  createResearchEntryInputSchema,
  researchEntrySchema,
  researchEntryUnavailableSchema,
  updateResearchEntryInputSchema,
  type ResearchEntryList,
} from "@/domain/research";
import type { ResearchRepository } from "@/application/ports/research-repository";
import type { HttpClient } from "@/adapters/http/http-client";
import { unsupportedOperation } from "@/adapters/http/mappers";
import { backendDeleteResultSchema } from "@/adapters/http/contracts";

export class HttpResearchRepository implements ResearchRepository {
  constructor(private readonly client: HttpClient) {}

  private pathId(id: string): string {
    return encodeURIComponent(parseContract(uuidSchema, id, "research entry id"));
  }

  async listEntries(
    entityRef: { readonly type: "observation" | "connection"; readonly id: string },
    signal?: AbortSignal,
  ) {
    const parsed = parseContract(entityRefSchema, entityRef, "entity ref");
    return this.client.get(
      "/research/entries",
      z.array(researchEntrySchema),
      {
        query: { entityType: parsed.type, entityId: parsed.id },
        signal,
      },
    );
  }

  /**
   * The accepted BE-04 HTTP route exposes only validated entries (the server
   * filters malformed rows before responding). Validate each item defensively
   * and classify any invalid row instead of leaking raw unvalidated content.
   */
  async listEntriesWithStatus(
    entityRef: { readonly type: "observation" | "connection"; readonly id: string },
    signal?: AbortSignal,
  ): Promise<ResearchEntryList> {
    const parsed = parseContract(entityRefSchema, entityRef, "entity ref");
    const raw = await this.client.get(
      "/research/entries",
      z.array(z.unknown()),
      {
        query: { entityType: parsed.type, entityId: parsed.id },
        signal,
      },
    );
    const entries: ResearchEntryList["entries"] = [];
    const unavailable: ResearchEntryList["unavailable"] = [];
    for (const item of raw) {
      const entry = researchEntrySchema.safeParse(item);
      if (entry.success) {
        if (
          entry.data.entityRef.type === parsed.type &&
          entry.data.entityRef.id === parsed.id
        ) {
          entries.push(entry.data);
        }
        continue;
      }
      const record =
        item && typeof item === "object"
          ? (item as Record<string, unknown>)
          : null;
      const id = uuidSchema.safeParse(record?.id);
      const ref = entityRefSchema.safeParse(record?.entityRef);
      if (!id.success || !ref.success) {
        throw new SymposiumError(
          "internal",
          "The server returned an invalid research entry list.",
          { cause: entry.error },
        );
      }
      const typeCandidate = record?.type;
      const versionCandidate = record?.version;
      unavailable.push(
        parseContract(
          researchEntryUnavailableSchema,
          {
            id: id.data,
            entityRef: ref.data,
            type:
              typeof typeCandidate === "string" &&
              ["hypothesis", "raw_thought", "investigation"].includes(
                typeCandidate,
              )
                ? typeCandidate
                : null,
            version:
              typeof versionCandidate === "number" &&
              Number.isInteger(versionCandidate) &&
              versionCandidate > 0
                ? versionCandidate
                : null,
            reason: "invalid_record",
            message:
              "This research entry could not be validated and was not loaded.",
          },
          "unavailable research entry",
        ),
      );
    }
    return { entries, unavailable };
  }

  async createEntry(
    input: z.infer<typeof createResearchEntryInputSchema>,
    options: { readonly idempotencyKey: string; readonly signal?: AbortSignal },
  ) {
    return this.client.request("/research/entries", {
      method: "POST",
      body: input,
      bodySchema: createResearchEntryInputSchema,
      responseSchema: researchEntrySchema,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    });
  }

  async resolveCreateEntry(): Promise<never> {
    throw unsupportedOperation(
      "Research creation recovery lookup",
      "BE-04 exposes no HTTP endpoint for resolving a persisted create:research idempotency key; create retries remain idempotent, and recovery resolution awaits a backend endpoint addition.",
    );
  }

  async updateEntry(
    id: string,
    input: z.infer<typeof updateResearchEntryInputSchema>,
    signal?: AbortSignal,
  ) {
    return this.client.request(
      `/research/entries/${this.pathId(id)}`,
      {
        method: "PATCH",
        body: input,
        bodySchema: updateResearchEntryInputSchema,
        responseSchema: researchEntrySchema,
        signal,
      },
    );
  }

  async deleteEntry(
    id: string,
    options: {
      readonly expectedVersion: number;
      readonly idempotencyKey?: string;
      readonly signal?: AbortSignal;
    },
  ): Promise<void> {
    const entryId = parseContract(uuidSchema, id, "research entry id");
    const body = parseContract(
      versionedDeleteInputSchema,
      {
        expectedVersion: options.expectedVersion,
        ...(options.idempotencyKey
          ? { idempotencyKey: options.idempotencyKey }
          : {}),
      },
      "research deletion",
    );
    const result = await this.client.request(
      `/research/entries/${this.pathId(entryId)}`,
      {
        method: "DELETE",
        body,
        bodySchema: versionedDeleteInputSchema,
        responseSchema: backendDeleteResultSchema,
        idempotencyKey: options.idempotencyKey,
        signal: options.signal,
      },
    );
    if (result.id !== entryId) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected research deletion response.",
      );
    }
  }
}
