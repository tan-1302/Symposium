"use client";

import type { GenerationRepository } from "@/application/ports/generation-repository";
import type { ClusterRepository } from "@/application/ports/cluster-repository";
import type { SuggestionRepository } from "@/application/ports/suggestion-repository";
import { unsupportedOperation } from "@/adapters/http/mappers";

function unsupported(feature: string): never {
  throw unsupportedOperation(
    feature,
    "No HTTP endpoint exists in the accepted BE-02 ... BE-06 backend contracts; generation workers, clusters and suggestions remain FE-12B/AI-01 backend dependencies.",
  );
}

/** Explicit fail-closed generation port for API mode (no demo fallback). */
export class UnsupportedGenerationRepository implements GenerationRepository {
  async createJob(): Promise<never> {
    return unsupported("Generation job creation");
  }
  async getJob(): Promise<never> {
    return unsupported("Generation job lookup");
  }
  async listJobs(): Promise<never> {
    return unsupported("Generation job listing");
  }
  async cancelJob(): Promise<never> {
    return unsupported("Generation job cancellation");
  }
  async retryJob(): Promise<never> {
    return unsupported("Generation job retry");
  }
  async getQuota(): Promise<never> {
    return unsupported("Generation quota lookup");
  }
}

export class UnsupportedClusterRepository implements ClusterRepository {
  async listClusters(): Promise<never> {
    return unsupported("Graph cluster listing");
  }
  async createCluster(): Promise<never> {
    return unsupported("Graph cluster creation");
  }
  async updateCluster(): Promise<never> {
    return unsupported("Graph cluster update");
  }
  async deleteCluster(): Promise<never> {
    return unsupported("Graph cluster deletion");
  }
}

export class UnsupportedSuggestionRepository implements SuggestionRepository {
  async listSuggestions(): Promise<never> {
    return unsupported("Suggestion listing");
  }
  async generateSuggestions(): Promise<never> {
    return unsupported("Suggestion generation");
  }
  async acceptSuggestion(): Promise<never> {
    return unsupported("Suggestion acceptance");
  }
  async rejectSuggestion(): Promise<never> {
    return unsupported("Suggestion rejection");
  }
}
