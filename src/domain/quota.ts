import { z } from "zod";

import {
  isSymposiumError,
  isoDateSchema,
  SymposiumError,
} from "@/domain/contracts";

/**
 * FE-06-R1 simulated quota contract.
 *
 * This is a deterministic demo allowance, NOT real provider credits, billing
 * or money. Production quotas belong to the future backend/worker boundary.
 */
export const SIMULATED_QUOTA_SCOPE = "simulated-actor-period" as const;
export const SIMULATED_QUOTA_PERIOD = "utc-day" as const;
/** Synthetic test value; not presented as production policy. */
export const DEFAULT_SIMULATED_QUOTA_ALLOWANCE = 5;
export const MAX_SIMULATED_QUOTA_ALLOWANCE = 100;

export const simulatedQuotaStates = [
  "available",
  "approaching",
  "exhausted",
] as const;

export const simulatedQuotaStateSchema = z.enum(simulatedQuotaStates);
export type SimulatedQuotaState = z.infer<typeof simulatedQuotaStateSchema>;

export const generationQuotaDtoSchema = z
  .object({
    scope: z.literal(SIMULATED_QUOTA_SCOPE),
    simulated: z.literal(true),
    period: z.literal(SIMULATED_QUOTA_PERIOD),
    periodKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    allowance: z.number().int().min(0).max(MAX_SIMULATED_QUOTA_ALLOWANCE),
    used: z.number().int().min(0),
    reserved: z.number().int().min(0),
    remaining: z.number().int().min(0),
    workspaceUsed: z.number().int().min(0),
    workspaceReserved: z.number().int().min(0),
    canGenerate: z.boolean(),
    state: simulatedQuotaStateSchema,
    resetsAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export type GenerationQuotaDTO = z.infer<typeof generationQuotaDtoSchema>;

export const SIMULATED_QUOTA_EXHAUSTED_FIELD_ERROR =
  "simulated_quota_exhausted";

export const SIMULATED_QUOTA_EXHAUSTED_MESSAGE =
  "Simulated demo generation allowance is exhausted for this period. Existing research, notes, sources and attachments remain available. Wait for the allowance to reset, reuse a cached result, or use the demo quota reset control.";

export const SIMULATED_QUOTA_RESET_BLOCKED_FIELD_ERROR =
  "simulated_quota_reset_blocked";

export const SIMULATED_QUOTA_RESET_BLOCKED_MESSAGE =
  "Simulated demo quota reset is unavailable while generation reservations are pending. Complete or cancel pending generation first.";

export function simulatedQuotaStateFor(
  remaining: number,
  allowance: number,
): SimulatedQuotaState {
  if (remaining <= 0) return "exhausted";
  if (remaining >= allowance) return "available";
  const approachingThreshold =
    allowance <= 0 ? 0 : Math.max(1, Math.ceil(allowance * 0.2));
  return remaining <= approachingThreshold ? "approaching" : "available";
}

export function simulatedQuotaPeriodFor(now: string): {
  readonly periodKey: string;
  readonly resetsAt: string;
} {
  const parsed = new Date(now);
  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth();
  const day = parsed.getUTCDate();
  const start = Date.UTC(year, month, day);
  return {
    periodKey: new Date(start).toISOString().slice(0, 10),
    resetsAt: new Date(start + 24 * 60 * 60 * 1000).toISOString(),
  };
}

export function createSimulatedQuotaExhaustedError(): SymposiumError {
  return new SymposiumError("rate_limited", SIMULATED_QUOTA_EXHAUSTED_MESSAGE, {
    fieldErrors: {
      quota: [SIMULATED_QUOTA_EXHAUSTED_FIELD_ERROR],
    },
  });
}

export function isSimulatedQuotaExhaustedError(error: unknown): boolean {
  return (
    isSymposiumError(error) &&
    error.code === "rate_limited" &&
    Boolean(
      error.fieldErrors?.quota?.includes(
        SIMULATED_QUOTA_EXHAUSTED_FIELD_ERROR,
      ),
    )
  );
}

export function createSimulatedQuotaResetBlockedError(): SymposiumError {
  return new SymposiumError(
    "conflict",
    SIMULATED_QUOTA_RESET_BLOCKED_MESSAGE,
    {
      fieldErrors: {
        quota: [SIMULATED_QUOTA_RESET_BLOCKED_FIELD_ERROR],
      },
    },
  );
}

export function isSimulatedQuotaResetBlockedError(error: unknown): boolean {
  return (
    isSymposiumError(error) &&
    error.code === "conflict" &&
    Boolean(
      error.fieldErrors?.quota?.includes(
        SIMULATED_QUOTA_RESET_BLOCKED_FIELD_ERROR,
      ),
    )
  );
}
