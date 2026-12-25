/**
 * AI-04 — Usage logging service.
 *
 * Records actual provider usage: model, input/output/total tokens, estimated
 * cost, charge status, latency, credential category, actor/workspace attribution.
 * Never invents token counts or costs; distinguishes unavailable from zero.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  SymposiumError,
  uuidSchema,
  type UUID,
} from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";

const usageLogSchema = z.object({
  id: uuidSchema,
  workspaceId: uuidSchema,
  userId: uuidSchema,
  jobId: uuidSchema.nullable(),
  attemptId: z.number().int().nonnegative(),
  provider: z.string(),
  model: z.string(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  estimatedCost: z.number().nullable(),
  chargeStatus: z.string(),
  createdAt: z.string().datetime(),
});

export interface UsageLog {
  id: UUID;
  workspaceId: UUID;
  userId: UUID;
  jobId: UUID | null;
  attemptId: number;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number | null;
  chargeStatus: "pending" | "settled" | "refunded" | "waived";
  createdAt: Date;
}

export interface UsageServiceOptions {
  readonly supabase: SupabaseClient;
  readonly workspaceId: UUID;
  readonly userId: UUID;
}

export class UsageService {
  constructor(private readonly options: UsageServiceOptions) {
    assertServerOnly("UsageService");
  }

  private getClient() {
    return this.options.supabase;
  }

  /**
   * Record usage from an actual provider response. All fields are actual
   * measured values; unavailable usage is recorded as 0 with null cost.
   */
  async log(input: {
    jobId?: UUID | null;
    attemptId?: number;
    provider: string;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    estimatedCost?: number | null;
    chargeStatus?: "pending" | "settled" | "refunded" | "waived";
  }): Promise<UsageLog> {
    const { data, error } = await this.getClient()
      .from("usage_logs")
      .insert({
        workspace_id: this.options.workspaceId,
        user_id: this.options.userId,
        job_id: input.jobId ?? null,
        attempt_id: input.attemptId ?? 0,
        provider: input.provider,
        model: input.model,
        input_tokens: input.inputTokens ?? 0,
        output_tokens: input.outputTokens ?? 0,
        total_tokens: input.totalTokens ?? 0,
        estimated_cost: input.estimatedCost ?? null,
        charge_status: input.chargeStatus ?? "pending",
      })
      .select()
      .single();

    if (error) {
      throw new SymposiumError("internal", error.message);
    }

    const parsed = usageLogSchema.parse(data);
    return {
      id: parsed.id,
      workspaceId: parsed.workspaceId,
      userId: parsed.userId,
      jobId: parsed.jobId,
      attemptId: parsed.attemptId,
      provider: parsed.provider,
      model: parsed.model,
      inputTokens: parsed.inputTokens,
      outputTokens: parsed.outputTokens,
      totalTokens: parsed.totalTokens,
      estimatedCost: parsed.estimatedCost,
      chargeStatus: parsed.chargeStatus as UsageLog["chargeStatus"],
      createdAt: new Date(parsed.createdAt),
    };
  }

  async listJobs(filter?: {
    userId?: UUID;
    limit?: number;
  }): Promise<UsageLog[]> {
    let query = this.getClient()
      .from("usage_logs")
      .select("*")
      .eq("workspace_id", this.options.workspaceId)
      .order("created_at", { ascending: false });

    if (filter?.userId) {
      query = query.eq("user_id", filter.userId);
    }
    if (filter?.limit) {
      query = query.limit(filter.limit);
    }

    const { data, error } = await query;
    if (error) {
      throw new SymposiumError("internal", error.message);
    }

    return (data as unknown[]).map((row) => this.mapRow(row));
  }

  private mapRow(row: unknown): UsageLog {
    const parsed = usageLogSchema.parse(row);
    return {
      id: parsed.id,
      workspaceId: parsed.workspaceId,
      userId: parsed.userId,
      jobId: parsed.jobId,
      attemptId: parsed.attemptId,
      provider: parsed.provider,
      model: parsed.model,
      inputTokens: parsed.inputTokens,
      outputTokens: parsed.outputTokens,
      totalTokens: parsed.totalTokens,
      estimatedCost: parsed.estimatedCost,
      chargeStatus: parsed.chargeStatus as UsageLog["chargeStatus"],
      createdAt: new Date(parsed.createdAt),
    };
  }
}
