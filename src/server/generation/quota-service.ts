/**
 * AI-04 — Quota reservation service.
 *
 * Atomic quota reservation with worst-case cost estimation before provider
 * execution, usage settlement on completion/failure, and reservation release.
 * Prevents concurrent reservation bypass and duplicate settlement.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  SymposiumError,
  uuidSchema,
  type UUID,
} from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";

const reservationResultSchema = z.object({
  id: uuidSchema,
  userId: uuidSchema,
  jobId: uuidSchema.nullable(),
  reservedUnits: z.number().nonnegative(),
  settledUnits: z.number().nonnegative(),
  state: z.string(),
  expiresAt: z.string().datetime(),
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
  readonly supabase: SupabaseClient;
  readonly userId: UUID;
}

export class QuotaService {
  constructor(private readonly options: QuotaServiceOptions) {
    assertServerOnly("QuotaService");
  }

  private getClient() {
    return this.options.supabase;
  }

  /**
   * Atomically reserve quota units for a job. Returns the reservation.
   * Enforces per-user concurrent and daily limits.
   */
  async reserve(input: {
    reservedUnits: number;
    jobId?: UUID | null;
    expiresInMinutes?: number;
  }): Promise<QuotaReservation> {
    const { data, error } = await this.getClient()
      .rpc("reserve_quota", {
        p_user_id: this.options.userId,
        p_job_id: input.jobId ?? null,
        p_reserved_units: input.reservedUnits,
        p_expires_in_minutes: input.expiresInMinutes ?? 60,
      });

    if (error) {
      if (error.message.includes("quota") || error.message.includes("limit")) {
        throw new SymposiumError("rate_limited", error.message, {
          fieldErrors: { quota: [error.message] },
        });
      }
      throw new SymposiumError("internal", error.message);
    }

    const parsed = reservationResultSchema.parse(data);
    return {
      id: parsed.id,
      userId: parsed.userId,
      jobId: parsed.jobId,
      reservedUnits: parsed.reservedUnits,
      settledUnits: parsed.settledUnits,
      state: parsed.state as QuotaReservation["state"],
      expiresAt: new Date(parsed.expiresAt),
    };
  }

  /**
   * Settle (charge) reserved units after provider execution.
   * Idempotent: only settles if state is 'reserved'.
   */
  async settle(input: { reservedUnits: number; jobId: UUID }): Promise<void> {
    const { error } = await this.getClient()
      .rpc("settle_quota", {
        p_user_id: this.options.userId,
        p_job_id: input.jobId,
        p_settled_units: input.reservedUnits,
      });

    if (error) {
      throw new SymposiumError("internal", error.message);
    }
  }

  /**
   * Release unused reservation (e.g. on cancellation or failure).
   */
  async release(jobId: UUID): Promise<void> {
    const { error } = await this.getClient()
      .rpc("release_quota", {
        p_user_id: this.options.userId,
        p_job_id: jobId,
      });

    if (error) {
      throw new SymposiumError("internal", error.message);
    }
  }

  /**
   * Get current reservation for a job.
   */
  async getReservation(jobId: UUID): Promise<QuotaReservation | null> {
    const { data, error } = await this.getClient()
      .from("quota_reservations")
      .select("*")
      .eq("user_id", this.options.userId)
      .eq("job_id", jobId)
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        return null;
      }
      throw new SymposiumError("internal", error.message);
    }

    const parsed = reservationResultSchema.parse(data);
    return {
      id: parsed.id,
      userId: parsed.userId,
      jobId: parsed.jobId,
      reservedUnits: parsed.reservedUnits,
      settledUnits: parsed.settledUnits,
      state: parsed.state as QuotaReservation["state"],
      expiresAt: new Date(parsed.expiresAt),
    };
  }
}
