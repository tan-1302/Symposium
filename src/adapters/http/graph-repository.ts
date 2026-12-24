"use client";

import { z } from "zod";

import {
  graphViewKeys,
} from "@/domain/graph";
import { parseContract, uuidSchema } from "@/domain/contracts";
import {
  archivePreviewSchema,
  archiveResultSchema,
  connectionSchema,
  createConnectionInputSchema,
  createObservationInputSchema,
  graphLayoutSchema,
  graphQuerySchema,
  graphSnapshotSchema,
  knowledgeSearchQuerySchema,
  knowledgeSearchResultSchema,
  layoutPatchInputSchema,
  observationSchema,
  updateConnectionInputSchema,
  updateObservationInputSchema,
} from "@/domain/graph";
import type {
  GraphManagementRepository,
  GraphQuery,
} from "@/application/ports/graph-repository";
import type { HttpClient } from "@/adapters/http/http-client";
import { unsupportedOperation } from "@/adapters/http/mappers";

const viewKeySchema = z.enum(graphViewKeys);
const archiveBodySchema = z
  .object({ expectedVersion: z.number().int().positive() })
  .strict();

export class HttpGraphRepository implements GraphManagementRepository {
  constructor(private readonly client: HttpClient) {}

  private pathId(id: string, label: string): string {
    return encodeURIComponent(parseContract(uuidSchema, id, label));
  }

  async getGraph(
    query: GraphQuery = {},
    signal?: AbortSignal,
  ): Promise<z.infer<typeof graphSnapshotSchema>> {
    const parsed = parseContract(graphQuerySchema, query, "graph query");
    if (parsed.cursor) {
      throw unsupportedOperation(
        "Graph cursor pagination",
        "The accepted BE-03 GET /graph route returns a complete snapshot and does not accept cursor, limit or focus parameters; continuation awaits the BE-07 pagination contract.",
      );
    }
    if (parsed.focusId) {
      throw unsupportedOperation(
        "Focused graph snapshot",
        "The accepted BE-03 GET /graph route does not accept a focusId parameter. Use the full view snapshot until backend filtering is available.",
      );
    }
    const viewKey = parsed.viewKey
      ? parseContract(viewKeySchema, parsed.viewKey, "graph view")
      : undefined;
    return this.client.get("/graph", graphSnapshotSchema, {
      query: { view: viewKey },
      signal,
    });
  }

  async getObservation(id: string, signal?: AbortSignal) {
    return this.client.get(
      `/graph/observations/${this.pathId(id, "observation id")}`,
      observationSchema,
      { signal },
    );
  }

  async getConnection(id: string, signal?: AbortSignal) {
    return this.client.get(
      `/graph/connections/${this.pathId(id, "connection id")}`,
      connectionSchema,
      { signal },
    );
  }

  async getLayout(
    viewKey: z.infer<typeof viewKeySchema>,
    signal?: AbortSignal,
  ) {
    const key = parseContract(viewKeySchema, viewKey, "graph view");
    return this.client.get(
      `/graph/layouts/${encodeURIComponent(key)}`,
      graphLayoutSchema,
      { signal },
    );
  }

  async patchLayout(
    viewKey: z.infer<typeof viewKeySchema>,
    input: z.infer<typeof layoutPatchInputSchema>,
    signal?: AbortSignal,
  ) {
    const key = parseContract(viewKeySchema, viewKey, "graph view");
    return this.client.request(
      `/graph/layouts/${encodeURIComponent(key)}`,
      {
        method: "PATCH",
        body: input,
        bodySchema: layoutPatchInputSchema,
        responseSchema: graphLayoutSchema,
        signal,
      },
    );
  }

  async createObservation(
    input: z.infer<typeof createObservationInputSchema>,
    options: { readonly idempotencyKey: string; readonly signal?: AbortSignal },
  ) {
    return this.client.request("/graph/observations", {
      method: "POST",
      body: input,
      bodySchema: createObservationInputSchema,
      responseSchema: observationSchema,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    });
  }

  async createConnection(
    input: z.infer<typeof createConnectionInputSchema>,
    options: { readonly idempotencyKey: string; readonly signal?: AbortSignal },
  ) {
    return this.client.request("/graph/connections", {
      method: "POST",
      body: input,
      bodySchema: createConnectionInputSchema,
      responseSchema: connectionSchema,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    });
  }

  async updateObservation(
    id: string,
    input: z.infer<typeof updateObservationInputSchema>,
    signal?: AbortSignal,
  ) {
    return this.client.request(
      `/graph/observations/${this.pathId(id, "observation id")}`,
      {
        method: "PATCH",
        body: input,
        bodySchema: updateObservationInputSchema,
        responseSchema: observationSchema,
        signal,
      },
    );
  }

  async updateConnection(
    id: string,
    input: z.infer<typeof updateConnectionInputSchema>,
    signal?: AbortSignal,
  ) {
    return this.client.request(
      `/graph/connections/${this.pathId(id, "connection id")}`,
      {
        method: "PATCH",
        body: input,
        bodySchema: updateConnectionInputSchema,
        responseSchema: connectionSchema,
        signal,
      },
    );
  }

  async previewObservationArchive(id: string, signal?: AbortSignal) {
    return this.client.get(
      `/graph/observations/${this.pathId(id, "observation id")}/archive-preview`,
      archivePreviewSchema,
      { signal },
    );
  }

  async previewConnectionArchive(id: string, signal?: AbortSignal) {
    return this.client.get(
      `/graph/connections/${this.pathId(id, "connection id")}/archive-preview`,
      archivePreviewSchema,
      { signal },
    );
  }

  async archiveObservation(
    id: string,
    options: {
      readonly expectedVersion: number;
      readonly idempotencyKey?: string;
      readonly signal?: AbortSignal;
    },
  ) {
    return this.client.request(
      `/graph/observations/${this.pathId(id, "observation id")}/archive`,
      {
        method: "POST",
        body: { expectedVersion: options.expectedVersion },
        bodySchema: archiveBodySchema,
        responseSchema: archiveResultSchema,
        signal: options.signal,
      },
    );
  }

  async archiveConnection(
    id: string,
    options: {
      readonly expectedVersion: number;
      readonly idempotencyKey?: string;
      readonly signal?: AbortSignal;
    },
  ) {
    return this.client.request(
      `/graph/connections/${this.pathId(id, "connection id")}/archive`,
      {
        method: "POST",
        body: { expectedVersion: options.expectedVersion },
        bodySchema: archiveBodySchema,
        responseSchema: archiveResultSchema,
        signal: options.signal,
      },
    );
  }

  async search(
    query: z.infer<typeof knowledgeSearchQuerySchema>,
    signal?: AbortSignal,
  ) {
    const parsed = parseContract(
      knowledgeSearchQuerySchema,
      query,
      "search query",
    );
    return this.client.get(
      "/graph/search",
      z.array(knowledgeSearchResultSchema),
      {
        query: { q: parsed.text },
        signal,
      },
    );
  }
}
