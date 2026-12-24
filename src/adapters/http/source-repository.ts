"use client";

import {
  entityRefSchema,
  parseContract,
  SymposiumError,
  uuidSchema,
  type EntityRef,
} from "@/domain/contracts";
import {
  manualSourceDtoSchema,
  manualSourceInputSchema,
  type ManualSourceDTO,
  type ManualSourceInput,
} from "@/domain/sources";
import {
  createSourceInputSchema,
  linkSourceInputSchema,
  sourceLinkSchema,
  sourceRecordSchema,
} from "@/domain/research-sources";
import type { SourceRepository } from "@/application/ports/source-repository";
import type { HttpClient } from "@/adapters/http/http-client";
import { backendUnlinkResultSchema } from "@/adapters/http/contracts";
import { unsupportedOperation } from "@/adapters/http/mappers";

const HTTP_LINK_PREFIX = "http-link:";

interface ParsedLinkKey {
  readonly linkId: string;
  readonly entityRef: EntityRef;
}

export function encodeHttpLinkKey(linkId: string, entityRef: EntityRef): string {
  return `${HTTP_LINK_PREFIX}${linkId}:${entityRef.type}:${entityRef.id}`;
}

export function decodeHttpLinkKey(linkKey: string): ParsedLinkKey | null {
  if (!linkKey.startsWith(HTTP_LINK_PREFIX)) return null;
  const parts = linkKey.slice(HTTP_LINK_PREFIX.length).split(":");
  if (parts.length !== 3) return null;
  const [linkId, type, entityId] = parts;
  const id = uuidSchema.safeParse(linkId);
  const ref = entityRefSchema.safeParse({ type, id: entityId });
  if (!id.success || !ref.success) return null;
  return { linkId: id.data, entityRef: ref.data };
}

export class HttpSourceRepository implements SourceRepository {
  constructor(private readonly client: HttpClient) {}

  async listManualSources(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<ManualSourceDTO[]> {
    void entityRef;
    void signal;
    throw unsupportedOperation(
      "Workspace manual-source listing",
      "BE-04 exposes source create/list, link and unlink endpoints but no HTTP listing of entity-scoped source links with link IDs; editing/unlinking persisted manual links requires a backend endpoint addition.",
    );
  }

  async createManualSource(
    entityRef: EntityRef,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO> {
    const ref = parseContract(entityRefSchema, entityRef, "entity ref");
    const parsed = parseContract(manualSourceInputSchema, input, "manual source");
    const createBody = parseContract(
      createSourceInputSchema,
      {
        title: parsed.title,
        url: parsed.url,
        authors: parsed.authors,
        publisher: parsed.publisher,
        publishedAt: parsed.publishedAt,
        retrievedAt: parsed.retrievedAt,
        sourceType: parsed.sourceType,
        snippet: parsed.snippet,
      },
      "workspace source",
    );
    const record = await this.client.request("/sources", {
      method: "POST",
      body: createBody,
      bodySchema: createSourceInputSchema,
      responseSchema: sourceRecordSchema,
    });
    const citationKey =
      parsed.citationKey && parsed.citationKey.trim().length > 0
        ? parsed.citationKey
        : `manual-${record.id.slice(0, 8)}`;
    const linkInput = parseContract(
      linkSourceInputSchema,
      {
        sourceId: record.id,
        visibility: "pre_reveal",
        citationKey,
      },
      "source link",
    );
    const link = await this.client.request("/sources/links", {
      method: "POST",
      body: { entityRef: ref, link: linkInput },
      responseSchema: sourceLinkSchema,
    });
    if (
      link.entityRef.type !== ref.type ||
      link.entityRef.id !== ref.id ||
      link.source.id !== record.id
    ) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected source-link response.",
      );
    }
    return parseContract(
      manualSourceDtoSchema,
      {
        linkKey: encodeHttpLinkKey(link.id, ref),
        id: link.source.id,
        entityRef: ref,
        title: link.source.title,
        url: link.source.url,
        authors: [...link.source.authors],
        publisher: link.source.publisher,
        publishedAt: link.source.publishedAt,
        retrievedAt: link.source.retrievedAt,
        sourceType: link.source.sourceType,
        snippet: link.source.snippet,
        citationKey: link.citationKey,
        visibility: link.visibility,
        revisionId: link.revisionId,
        manual: true,
      },
      "manual source",
    );
  }

  async updateManualSource(
    linkKey: string,
    input: ManualSourceInput,
  ): Promise<ManualSourceDTO> {
    void linkKey;
    void input;
    throw unsupportedOperation(
      "Workspace manual-source update",
      "BE-04 has no endpoint to update a source record or its link after creation.",
    );
  }

  async unlinkManualSource(linkKey: string): Promise<void> {
    const parsed = decodeHttpLinkKey(linkKey);
    if (!parsed) {
      throw unsupportedOperation(
        "Workspace manual-source unlink",
        "Only links created by this HTTP adapter can be unlinked because BE-04 has no endpoint for listing persisted source-link IDs.",
      );
    }
    const result = await this.client.request(
      `/sources/links/${encodeURIComponent(parsed.linkId)}`,
      {
        method: "DELETE",
        query: {
          entityType: parsed.entityRef.type,
          entityId: parsed.entityRef.id,
        },
        responseSchema: backendUnlinkResultSchema,
      },
    );
    if (result.id !== parsed.linkId) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected source unlink response.",
      );
    }
  }
}
