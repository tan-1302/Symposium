/**
 * AI-04 — Usage logging service.
 *
 * Records actual provider usage: model, input/output/total tokens, estimated
 * cost, charge status and actor/workspace attribution. Never invents token
 * counts or costs; distinguishes unavailable from zero. Reaches private
 * usage_logs only through service-role account_api RPCs.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { SymposiumError, uuidSchema, type UUID } from "@/domain/contracts";
import { createServerServiceRoleClient } from "@/server/account/service-client";
import { assertServerOnly } from "@/server/config";

const usageLogRowSchema = z.object({
  id: uuidSchema,
  workspace_id: uuidSchema,
  user_id: uuidSchema,
  job_id: uuidSchema.nullable(),
  attempt_id: z.number().int().nonnegative(),
  provider: z.string(),
  model: z.string(),
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
  estimated_cost: z.number().nullable(),
  charge_status: z.string(),
  created_at: z.string().min(1),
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
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly serviceClient?: SupabaseClient;
}

export class UsageService {
  constructor(private readonly options: UsageServiceOptions) {
    assertServerOnly("UsageService");
  }

  private getClient(): SupabaseClient {
    return this.options.serviceClient ?? createServerServiceRoleClient();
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
      .schema("account_api")
      .rpc("log_generation_usage", {
        p_workspace_id: this.options.workspaceId,
        p_user_id: this.options.userId,
        p_job_id: input.jobId ?? null,
        p_attempt_id: input.attemptId ?? 0,
        p_provider: input.provider,
        p_model: input.model,
        p_input_tokens: input.inputTokens ?? 0,
        p_output_tokens: input.outputTokens ?? 0,
        p_total_tokens: input.totalTokens ?? 0,
        p_estimated_cost: input.estimatedCost ?? null,
        p_charge_status: input.chargeStatus ?? "pending",
      });

    if (error) {
      throw new SymposiumError("internal", "Usage could not be recorded.");
    }
    if (!data) {
      throw new SymposiumError("internal", "Usage could not be recorded.");
    }
    return this.mapRow(data);
  }

  async listJobs(filter?: {
    userId?: UUID;
    limit?: number;
  }): Promise<UsageLog[]> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("list_generation_usage", {
        p_workspace_id: this.options.workspaceId,
        p_user_id: filter?.userId ?? null,
        p_limit: filter?.limit ?? 50,
      });

    if (error) {
      throw new SymposiumError("internal", "Usage could not be loaded.");
    }
    const rows = Array.isArray(data) ? data : [];
    return rows.map((row) => this.mapRow(row));
  }

  private mapRow(row: unknown): UsageLog {
    const parsed = usageLogRowSchema.parse(row);
    return {
      id: parsed.id,
      workspaceId: parsed.workspace_id,
      userId: parsed.user_id,
      jobId: parsed.job_id,
      attemptId: parsed.attempt_id,
      provider: parsed.provider,
      model: parsed.model,
      inputTokens: parsed.input_tokens,
      outputTokens: parsed.output_tokens,
      totalTokens: parsed.total_tokens,
      estimatedCost: parsed.estimated_cost,
      chargeStatus: parsed.charge_status as UsageLog["chargeStatus"],
      createdAt: new Date(parsed.created_at),
    };
  }
}
