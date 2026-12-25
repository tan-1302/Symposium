/**
 * AI-03 — Durable generation job service.
 *
 * Creates, claims, updates and finalizes generation jobs with lease-based
 * worker coordination. All state lives in `private.generation_jobs`; server
 * workers use service-role client with explicit per-job workspace verification.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  idempotencyKeySchema,
  parseContract,
  SymposiumError,
  uuidSchema,
  type UUID,
} from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";

const claimJobResultSchema = z.object({
  jobId: uuidSchema,
  workspaceId: uuidSchema,
  requestedBy: uuidSchema,
  operation: z.string(),
  request: z.record(z.string(), z.unknown()),
  requestHash: z.string(),
  idempotencyKey: z.string(),
  targetEntityType: z.string().nullable(),
  targetEntityId: uuidSchema.nullable(),
  state: z.string(),
  attempt: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  runAfter: z.string().datetime(),
  leaseToken: uuidSchema.nullable(),
  leaseUntil: z.string().datetime().nullable(),
  cancellationRequested: z.boolean(),
  safeErrorCode: z.string().nullable(),
  resultEntityType: z.string().nullable(),
  resultEntityId: uuidSchema.nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export interface GenerationJob {
  id: UUID;
  workspaceId: UUID;
  requestedBy: UUID;
  operation: string;
  request: Record<string, unknown>;
  requestHash: string;
  idempotencyKey: string;
  targetEntityType: "observation" | "connection" | null;
  targetEntityId: UUID | null;
  state: string;
  attempt: number;
  maxAttempts: number;
  runAfter: Date;
  leaseToken: UUID | null;
  leaseUntil: Date | null;
  cancellationRequested: boolean;
  safeErrorCode: string | null;
  resultEntityType: "observation" | "connection" | null;
  resultEntityId: UUID | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface GenerationJobServiceOptions {
  readonly supabase: SupabaseClient;
  readonly workspaceId: UUID;
}

export class GenerationJobService {
  constructor(private readonly options: GenerationJobServiceOptions) {
    assertServerOnly("GenerationJobService");
  }

  private getClient() {
    return this.options.supabase;
  }

  async createJob(input: {
    requestedBy: UUID;
    operation: string;
    request: Record<string, unknown>;
    requestHash: string;
    idempotencyKey: string;
    targetEntityType?: "observation" | "connection" | null;
    targetEntityId?: UUID | null;
    maxAttempts?: number;
  }): Promise<GenerationJob> {
    const key = parseContract(
      idempotencyKeySchema,
      input.idempotencyKey,
      "idempotencyKey",
    );

    const { data, error } = await this.getClient()
      .rpc("create_generation_job", {
        p_workspace_id: this.options.workspaceId,
        p_requested_by: input.requestedBy,
        p_operation: input.operation,
        p_request: input.request,
        p_request_hash: input.requestHash,
        p_idempotency_key: key,
        p_target_entity_type: input.targetEntityType ?? null,
        p_target_entity_id: input.targetEntityId ?? null,
        p_max_attempts: input.maxAttempts ?? 3,
      });

    if (error) {
      if (error.message.includes("idempotency")) {
        throw new SymposiumError("conflict", error.message, {
          fieldErrors: { idempotencyKey: [error.message] },
        });
      }
      throw new SymposiumError("internal", error.message);
    }

    const parsed = claimJobResultSchema.parse(data);
    return {
      id: parsed.jobId,
      workspaceId: parsed.workspaceId,
      requestedBy: parsed.requestedBy,
      operation: parsed.operation,
      request: parsed.request as Record<string, unknown>,
      requestHash: parsed.requestHash,
      idempotencyKey: parsed.idempotencyKey,
      targetEntityType: parsed.targetEntityType as "observation" | "connection" | null,
      targetEntityId: parsed.targetEntityId,
      state: parsed.state,
      attempt: parsed.attempt,
      maxAttempts: parsed.maxAttempts,
      runAfter: new Date(parsed.runAfter),
      leaseToken: parsed.leaseToken,
      leaseUntil: parsed.leaseUntil ? new Date(parsed.leaseUntil) : null,
      cancellationRequested: parsed.cancellationRequested,
      safeErrorCode: parsed.safeErrorCode,
      resultEntityType: parsed.resultEntityType as "observation" | "connection" | null,
      resultEntityId: parsed.resultEntityId,
      createdAt: new Date(parsed.createdAt),
      updatedAt: new Date(parsed.updatedAt),
    };
  }

  async getJob(jobId: UUID): Promise<GenerationJob | null> {
    const { data, error } = await this.getClient()
      .from("generation_jobs")
      .select("*")
      .eq("workspace_id", this.options.workspaceId)
      .eq("id", jobId)
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        return null;
      }
      throw new SymposiumError("internal", error.message);
    }

    return this.mapRow(data);
  }

  async listJobs(filter?: { state?: string; limit?: number }): Promise<GenerationJob[]> {
    let query = this.getClient()
      .from("generation_jobs")
      .select("*")
      .eq("workspace_id", this.options.workspaceId)
      .order("created_at", { ascending: false });

    if (filter?.state) {
      query = query.eq("state", filter.state);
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

  async cancelJob(jobId: UUID, leaseToken: UUID | null): Promise<boolean> {
    const { data, error } = await this.getClient()
      .rpc("cancel_generation_job", {
        p_job_id: jobId,
        p_lease_token: leaseToken ?? null,
      });

    if (error) {
      throw new SymposiumError("internal", error.message);
    }

    return data === true;
  }

  async retryJob(jobId: UUID): Promise<GenerationJob | null> {
    const { data, error } = await this.getClient()
      .rpc("retry_generation_job", {
        p_job_id: jobId,
        p_workspace_id: this.options.workspaceId,
      });

    if (error) {
      if (error.message.includes("not found") || error.message.includes("terminal")) {
        return null;
      }
      throw new SymposiumError("internal", error.message);
    }

    return this.mapRow(data);
  }

  async heartbeat(jobId: UUID, leaseToken: UUID, leaseMinutes = 30): Promise<void> {
    const { error } = await this.getClient()
      .rpc("heartbeat_generation_job", {
        p_job_id: jobId,
        p_lease_token: leaseToken,
        p_lease_minutes: leaseMinutes,
      });

    if (error) {
      throw new SymposiumError("internal", error.message);
    }
  }

  private mapRow(row: unknown): GenerationJob {
    const parsed = claimJobResultSchema.parse(row);
    return {
      id: parsed.jobId,
      workspaceId: parsed.workspaceId,
      requestedBy: parsed.requestedBy,
      operation: parsed.operation,
      request: parsed.request as Record<string, unknown>,
      requestHash: parsed.requestHash,
      idempotencyKey: parsed.idempotencyKey,
      targetEntityType: parsed.targetEntityType as "observation" | "connection" | null,
      targetEntityId: parsed.targetEntityId,
      state: parsed.state,
      attempt: parsed.attempt,
      maxAttempts: parsed.maxAttempts,
      runAfter: new Date(parsed.runAfter),
      leaseToken: parsed.leaseToken,
      leaseUntil: parsed.leaseUntil ? new Date(parsed.leaseUntil) : null,
      cancellationRequested: parsed.cancellationRequested,
      safeErrorCode: parsed.safeErrorCode,
      resultEntityType: parsed.resultEntityType as "observation" | "connection" | null,
      resultEntityId: parsed.resultEntityId,
      createdAt: new Date(parsed.createdAt),
      updatedAt: new Date(parsed.updatedAt),
    };
  }
}
