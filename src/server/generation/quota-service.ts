/**
 * AI-04 — Quota reservation service.
 *
 * Atomic quota reservation with worst-case cost estimation before provider
 * execution, usage settlement on completion/failure, and reservation release.
 * Reaches `private.quota_reservations` only through service-role account_api
 * RPCs after route-level session/membership authorization.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { SymposiumError, uuidSchema, type UUID } from "@/domain/contracts";
import { createServerServiceRoleClient } from "@/server/account/service-client";
import { assertServerOnly } from "@/server/config";

const reservationRowSchema = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  job_id: uuidSchema.nullable(),
  reserved_units: z.number().nonnegative(),
  settled_units: z.number().nonnegative(),
  state: z.string(),
  expires_at: z.string().min(1),
});

export interface QuotaReservation {
  id: UUID;
  userId: UUID;
  jobId: UUID | null;
  reservedUnits: number;
  settledUnits: number;
  state: "reserved" | "settled" | "released" | "expired";
  expiresAt: Date;
}

export interface QuotaServiceOptions {
  readonly userId: UUID;
  readonly serviceClient?: SupabaseClient;
}

function firstRow(data: unknown): unknown {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

export class QuotaService {
  constructor(private readonly options: QuotaServiceOptions) {
    assertServerOnly("QuotaService");
  }

  private getClient(): SupabaseClient {
    return this.options.serviceClient ?? createServerServiceRoleClient();
  }

  private mapReservation(row: unknown): QuotaReservation {
    const parsed = reservationRowSchema.parse(row);
    return {
      id: parsed.id,
      userId: parsed.user_id,
      jobId: parsed.job_id,
      reservedUnits: parsed.reserved_units,
      settledUnits: parsed.settled_units,
      state: parsed.state as QuotaReservation["state"],
      expiresAt: new Date(parsed.expires_at),
    };
  }

  /**
   * Atomically reserve quota units for a job. Returns the reservation.
   * Enforces per-user concurrent, daily and monthly limits.
   */
  async reserve(input: {
    reservedUnits: number;
    jobId?: UUID | null;
    expiresInMinutes?: number;
  }): Promise<QuotaReservation> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("reserve_quota", {
        p_user_id: this.options.userId,
        p_job_id: input.jobId ?? null,
        p_reserved_units: input.reservedUnits,
        p_expires_in_minutes: input.expiresInMinutes ?? 60,
      });

    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes("concurrent")) {
        throw new SymposiumError(
          "rate_limited",
          "Too many generations are already in progress. Wait for one to finish and try again.",
          { fieldErrors: { quota: ["concurrency_limit"] } },
        );
      }
      if (message.includes("daily")) {
        throw new SymposiumError(
          "rate_limited",
          "Daily generation limit reached. Try again after the limit resets.",
          { fieldErrors: { quota: ["daily_limit"] } },
        );
      }
      if (message.includes("monthly")) {
        throw new SymposiumError(
          "rate_limited",
          "Monthly generation limit reached. Try again after the limit resets.",
          { fieldErrors: { quota: ["monthly_limit"] } },
        );
      }
      if (message.includes("already exists")) {
        throw new SymposiumError(
          "conflict",
          "A generation reservation already exists for this job.",
        );
      }
      throw new SymposiumError(
        "internal",
        "Generation quota could not be reserved.",
      );
    }

    const row = firstRow(data);
    if (!row) {
      throw new SymposiumError(
        "internal",
        "Generation quota could not be reserved.",
      );
    }
    return this.mapReservation(row);
  }

  /**
   * Settle (charge) reserved units after provider execution.
   * Idempotent: only settles if state is 'reserved'.
   */
  async settle(input: { reservedUnits: number; jobId: UUID }): Promise<void> {
    const { error } = await this.getClient()
      .schema("account_api")
      .rpc("settle_quota", {
        p_user_id: this.options.userId,
        p_job_id: input.jobId,
        p_settled_units: input.reservedUnits,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "Generation usage could not be settled.",
      );
    }
  }

  /**
   * Release unused reservation (e.g. on cancellation or failure).
   */
  async release(jobId: UUID): Promise<void> {
    const { error } = await this.getClient()
      .schema("account_api")
      .rpc("release_quota", {
        p_user_id: this.options.userId,
        p_job_id: jobId,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "Generation quota could not be released.",
      );
    }
  }

  /**
   * Get current reservation for a job.
   */
  async getReservation(jobId: UUID): Promise<QuotaReservation | null> {
    const { data, error } = await this.getClient()
      .schema("account_api")
      .rpc("get_quota_reservation", {
        p_user_id: this.options.userId,
        p_job_id: jobId,
      });

    if (error) {
      throw new SymposiumError(
        "internal",
        "Generation quota could not be loaded.",
      );
    }
    if (!data) return null;
    return this.mapReservation(data);
  }
}
