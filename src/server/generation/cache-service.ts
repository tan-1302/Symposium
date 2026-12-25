/**
 * AI-04 — Generation cache service.
 *
 * Normalized cache identities preserve semantic differences: workspace,
 * operation, model, prompt version, schema version, language, generation
 * configuration, and canonical connection membership. Cache hits never
 * bypass authorization or research publication requirements.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  SymposiumError,
  type UUID,
} from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";

export interface GenerationCacheEntry {
  workspaceId: UUID;
  cacheKey: string;
  operation: string;
  artifactEntityType: "observation" | "connection" | null;
  artifactEntityId: UUID | null;
  createdAt: Date;
}

export interface CacheServiceOptions {
  readonly supabase: SupabaseClient;
  readonly workspaceId: UUID;
}

export class GenerationCacheService {
  constructor(private readonly options: CacheServiceOptions) {
    assertServerOnly("GenerationCacheService");
  }

  private getClient() {
    return this.options.supabase;
  }

  /**
   * Look up a cache entry by key. Returns null if not found.
   */
  async lookup(cacheKey: string): Promise<GenerationCacheEntry | null> {
    const { data, error } = await this.getClient()
      .from("generation_cache")
      .select("*")
      .eq("workspace_id", this.options.workspaceId)
      .eq("cache_key", cacheKey)
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        return null;
      }
      throw new SymposiumError("internal", error.message);
    }

    return {
      workspaceId: data.workspace_id as UUID,
      cacheKey: data.cache_key as string,
      operation: data.operation as string,
      artifactEntityType: data.artifact_entity_type as
        | "observation"
        | "connection"
        | null,
      artifactEntityId: data.artifact_entity_id as UUID | null,
      createdAt: new Date(data.created_at as string),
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
      .from("generation_cache")
      .upsert({
        workspace_id: this.options.workspaceId,
        cache_key: input.cacheKey,
        operation: input.operation,
        artifact_entity_type: input.artifactEntityType ?? null,
        artifact_entity_id: input.artifactEntityId ?? null,
        created_at: new Date().toISOString(),
      }, { onConflict: "workspace_id,cache_key" });

    if (error) {
      throw new SymposiumError("internal", error.message);
    }
  }

  /**
   * Invalidate a cache entry (explicit regeneration).
   */
  async invalidate(cacheKey: string): Promise<void> {
    const { error } = await this.getClient()
      .from("generation_cache")
      .delete()
      .eq("workspace_id", this.options.workspaceId)
      .eq("cache_key", cacheKey);

    if (error) {
      throw new SymposiumError("internal", error.message);
    }
  }
}
