/**
 * AI-03 — Durable generation job service.
 *
 * Creates, reads, lists, cancels and retries generation jobs with lease-based
 * worker coordination. All state lives in `private.generation_jobs`; server
 * code reaches it only through service-role `account_api` RPCs after the route
 * has verified the session actor and workspace membership.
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
import { createServerServiceRoleClient } from "@/server/account/service-client";
import { assertServerOnly } from "@/server/config";

const generationJobRowSchema = z
  .object({
    job_id: uuidSchema,
    workspace_id: uuidSchema,
    requested_by: uuidSchema,
    operation: z.string(),
    request: z.record(z.string(), z.unknown()),
    request_hash: z.string(),
    idempotency_key: z.string(),
    target_entity_type: z.string().nullable(),
    target_entity_id: uuidSchema.nullable(),
    state: z.string(),
    attempt: z.number().int().nonnegative(),
    max_attempts: z.number().int().positive(),
    run_after: z.string().min(1),
    lease_token: uuidSchema.nullable(),
    lease_until: z.string().min(1).nullable(),
    cancellation_requested: z.boolean(),
    safe_error_code: z.string().nullable(),
    result_entity_type: z.string().nullable(),
    result_entity_id: uuidSchema.nullable(),
    created_at: z.string().min(1),
    updated_at: z.string().min(1),
  })
  .strict();

const targetContextSchema = z
  .object({
    entityType: z.enum(["observation", "connection"]),
    entityId: uuidSchema,
    kind: z.string(),
    status: z.string(),
    version: z.number().int().positive(),
    title: z.string(),
    safeSummary: z.string(),
    memberIds: z.array(uuidSchema).max(64),
    members: z
      .array(
        z
          .object({
            id: uuidSchema,
            title: z.string(),
            safeSummary: z.string(),
            status: z.string(),
          })
          .strict(),
      )
      .max(64),
  })
  .strict();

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

export interface GenerationTargetContext {
  readonly entityType: "observation" | "connection";
  readonly entityId: UUID;
  readonly kind: string;
  readonly status: string;
  readonly version: number;
  readonly title: string;
  readonly safeSummary: string;
  readonly memberIds: readonly UUID[];
  readonly members: readonly {
    readonly id: UUID;
    readonly title: string;
    readonly safeSummary: string;
    readonly status: string;
  }[];
}

export interface GenerationJobServiceOptions {
  readonly workspaceId: UUID;
  readonly serviceClient?: SupabaseClient;
}

function firstRow(data: unknown): unknown {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

export class GenerationJobService {
  constructor(private readonly options: GenerationJobServiceOptions) {
    assertServerOnly("GenerationJobService");
  }

  private getClient(): SupabaseClient {
    return this.options.serviceClient ?? createServerServiceRoleClient();
  }

  private mapRow(row: unknown): GenerationJob {
    const parsed = generationJobRowSchema.parse(row);
    const targetType =
      parsed.target_entity_type === "observation" ||
      parsed.target_entity_type === "connection"
        ? parsed.target_entity_type
        : null;
    const resultType =
      parsed.result_entity_type === "observation" ||
      parsed.result_entity_type === "connection"
        ? parsed.result_entity_type
        : null;
    return {
      id: parsed.job_id,
      workspaceId: parsed.workspace_id,
      requestedBy: parsed.requested_by,
      operation: parsed.operation,
      request: parsed.request,
      requestHash: parsed.request_hash,
      idempotencyKey: parsed.idempotency_key,
      targetEntityType: targetType,
      targetEntityId: parsed.target_entity_id,
      state: parsed.state,
      attempt: parsed.attempt,
      maxAttempts: parsed.max_attempts,
      runAfter: new Date(parsed.run_after),
      leaseToken: parsed.lease_token,
      leaseUntil: parsed.lease_until ? new Date(parsed.lease_until) : null,
      cancellationRequested: parsed.cancellation_requested,
      safeErrorCode: parsed.safe_error_code,
      resultEntityType: resultType,
      resultEntityId: parsed.result_entity_id,
      createdAt: new Date(parsed.created_at),
      updatedAt: new Date(parsed.updated_at),
    };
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
      .schema("account_api")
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
      if (
        error.message.includes("idempotency") ||
        error.message.includes("duplicate key")
      ) {
        throw new SymposiumError(
          "conflict",
          "This generation request was already submitted with different parameters.",
          { fieldErrors: { idempotencyKey: ["idempotency_conflict"] } },
        );
      }
      throw new SymposiumError(
        "internal",
        "The generation job could not be created.",
      );
    }

    const row = firstRow(data);
    if (!row) {
      throw new SymposiumError(
        "internal",
        "The generation job could not be created.",
      );
    }
    return this.mapRow(row);
  }

  async getJob(jobId: UUID): Promise<GenerationJob | null> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("get_generation_job", {
        p_workspace_id: this.options.workspaceId,
        p_job_id: jobId,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "The generation job could not be loaded.",
      );
    }

    const row = firstRow(data);
    return row ? this.mapRow(row) : null;
  }

  async listJobs(filter?: {
    state?: string;
    limit?: number;
    targetEntityType?: "observation" | "connection";
    targetEntityId?: UUID;
  }): Promise<GenerationJob[]> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("list_generation_jobs", {
        p_workspace_id: this.options.workspaceId,
        p_limit: filter?.limit ?? 20,
        p_target_entity_type: filter?.targetEntityType ?? null,
        p_target_entity_id: filter?.targetEntityId ?? null,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "Generation jobs could not be loaded.",
      );
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    const jobs = rows.map((row) => this.mapRow(row));
    return filter?.state
      ? jobs.filter((job) => job.state === filter.state)
      : jobs;
  }

  async cancelJob(jobId: UUID, leaseToken: UUID | null): Promise<boolean> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("cancel_generation_job", {
        p_job_id: jobId,
        p_lease_token: leaseToken ?? null,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "The generation job could not be cancelled.",
      );
    }

    return data === true;
  }

  async retryJob(jobId: UUID): Promise<GenerationJob | null> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("retry_generation_job", {
        p_job_id: jobId,
        p_workspace_id: this.options.workspaceId,
      });

    if (error) {
      if (error.message.includes("not found")) {
        return null;
      }
      if (
        error.message.includes("retryable state") ||
        error.message.includes("Retries exhausted")
      ) {
        throw new SymposiumError(
          "conflict",
          error.message.includes("exhausted")
            ? "Retry attempts are exhausted for this job."
            : "This job cannot be retried in its current state.",
        );
      }
      throw new SymposiumError(
        "internal",
        "The generation job could not be retried.",
      );
    }

    const row = firstRow(data);
    return row ? this.mapRow(row) : null;
  }

  async heartbeat(
    jobId: UUID,
    leaseToken: UUID,
    leaseMinutes = 30,
  ): Promise<void> {
    const { error } = await this.getClient()
      .schema("account_api")
      .rpc("heartbeat_generation_job", {
        p_job_id: jobId,
        p_lease_token: leaseToken,
        p_lease_minutes: leaseMinutes,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "The generation lease could not be renewed.",
      );
    }
  }

  async getTarget(
    entityType: "observation" | "connection",
    entityId: UUID,
  ): Promise<GenerationTargetContext | null> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("get_generation_target", {
        p_workspace_id: this.options.workspaceId,
        p_entity_type: entityType,
        p_entity_id: entityId,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "The generation target could not be loaded.",
      );
    }
    if (!data) return null;
    return targetContextSchema.parse(data);
  }
}
