/**
 * AI-04 — Generation cache service.
 *
 * Normalized cache identities preserve semantic differences: workspace,
 * operation, model, prompt version, schema version, language, generation
 * configuration, and canonical connection membership. Cache hits never
 * bypass authorization or research publication requirements.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { SymposiumError, uuidSchema, type UUID } from "@/domain/contracts";
import { createServerServiceRoleClient } from "@/server/account/service-client";
import { assertServerOnly } from "@/server/config";

const cacheEntrySchema = z.object({
  workspace_id: uuidSchema,
  cache_key: z.string(),
  operation: z.string(),
  artifact_entity_type: z.enum(["observation", "connection"]).nullable(),
  artifact_entity_id: uuidSchema.nullable(),
  created_at: z.string().min(1),
});

export interface GenerationCacheEntry {
  workspaceId: UUID;
  cacheKey: string;
  operation: string;
  artifactEntityType: "observation" | "connection" | null;
  artifactEntityId: UUID | null;
  createdAt: Date;
}

export interface CacheServiceOptions {
  readonly workspaceId: UUID;
  readonly serviceClient?: SupabaseClient;
}

export class GenerationCacheService {
  constructor(private readonly options: CacheServiceOptions) {
    assertServerOnly("GenerationCacheService");
  }

  private getClient(): SupabaseClient {
    return this.options.serviceClient ?? createServerServiceRoleClient();
  }

  /**
   * Look up a cache entry by key. Returns null if not found.
   */
  async lookup(cacheKey: string): Promise<GenerationCacheEntry | null> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("lookup_generation_cache", {
        p_workspace_id: this.options.workspaceId,
        p_cache_key: cacheKey,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "The generation cache could not be checked.",
      );
    }
    if (!data) return null;

    const parsed = cacheEntrySchema.parse(data);
    return {
      workspaceId: parsed.workspace_id,
      cacheKey: parsed.cache_key,
      operation: parsed.operation,
      artifactEntityType: parsed.artifact_entity_type,
      artifactEntityId: parsed.artifact_entity_id,
      createdAt: new Date(parsed.created_at),
    };
  }

  /**
   * Store a cache entry. Idempotent: same key overwrites artifact reference.
   */
  async store(input: {
    cacheKey: string;
    operation: string;
    artifactEntityType?: "observation" | "connection" | null;
    artifactEntityId?: UUID | null;
  }): Promise<void> {
    const { error } = await this.getClient()
      .schema("account_api")
      .rpc("store_generation_cache", {
        p_workspace_id: this.options.workspaceId,
        p_cache_key: input.cacheKey,
        p_operation: input.operation,
        p_artifact_entity_type: input.artifactEntityType ?? null,
        p_artifact_entity_id: input.artifactEntityId ?? null,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "The generation cache could not be updated.",
      );
    }
  }

  /**
   * Invalidate a cache entry (explicit regeneration).
   */
  async invalidate(cacheKey: string): Promise<void> {
    const { error } = await this.getClient()
      .schema("account_api")
      .rpc("delete_generation_cache", {
        p_workspace_id: this.options.workspaceId,
        p_cache_key: cacheKey,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "The generation cache could not be invalidated.",
      );
    }
  }
}
