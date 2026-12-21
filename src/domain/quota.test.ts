import { describe, expect, it } from "vitest";

import {
  createSimulatedQuotaExhaustedError,
  generationQuotaDtoSchema,
  isSimulatedQuotaExhaustedError,
  simulatedQuotaPeriodFor,
  simulatedQuotaStateFor,
} from "@/domain/quota";
import { parseContract, SymposiumError } from "@/domain/contracts";
import {
  generationJobDtoSchema,
  isSimulatedProvenance,
} from "@/domain/generation";

describe("FE-06-R1 simulated quota contracts", () => {
  it("derives deterministic UTC-day periods and reset timestamps", () => {
    const beforeMidnight = simulatedQuotaPeriodFor("2026-12-20T23:59:59.500Z");
    expect(beforeMidnight).toEqual({
      periodKey: "2026-12-20",
      resetsAt: "2026-12-21T00:00:00.000Z",
    });
    const afterMidnight = simulatedQuotaPeriodFor("2026-12-21T00:00:00.000Z");
    expect(afterMidnight).toEqual({
      periodKey: "2026-12-21",
      resetsAt: "2026-12-22T00:00:00.000Z",
    });
  });

  it("classifies available, approaching and exhausted simulated allowance states", () => {
    expect(simulatedQuotaStateFor(1, 1)).toBe("available");
    expect(simulatedQuotaStateFor(5, 5)).toBe("available");
    expect(simulatedQuotaStateFor(1, 5)).toBe("approaching");
    expect(simulatedQuotaStateFor(1, 2)).toBe("approaching");
    expect(simulatedQuotaStateFor(0, 5)).toBe("exhausted");
    expect(simulatedQuotaStateFor(0, 1)).toBe("exhausted");
  });

  it("validates safe quota DTOs and rejects invented fields or labels", () => {
    const dto = parseContract(
      generationQuotaDtoSchema,
      {
        scope: "simulated-actor-period",
        simulated: true,
        period: "utc-day",
        periodKey: "2026-12-20",
        allowance: 5,
        used: 1,
        reserved: 0,
        remaining: 4,
        workspaceUsed: 1,
        workspaceReserved: 0,
        canGenerate: true,
        state: "available",
        resetsAt: "2026-12-21T00:00:00.000Z",
        updatedAt: "2026-12-20T10:00:00.000Z",
      },
      "quota",
    );
    expect(dto.remaining).toBe(4);
    expect(() =>
      parseContract(
        generationQuotaDtoSchema,
        { ...dto, simulated: false },
        "quota",
      ),
    ).toThrow(SymposiumError);
    expect(() =>
      parseContract(
        generationQuotaDtoSchema,
        { ...dto, realBalanceUsd: 12.5 },
        "quota",
      ),
    ).toThrow();
    expect(() =>
      parseContract(
        generationQuotaDtoSchema,
        { ...dto, remaining: 99 },
        "quota",
      ),
    ).not.toThrow();
  });

  it("creates a typed rate_limited quota error that UI can distinguish", () => {
    const error = createSimulatedQuotaExhaustedError();
    expect(error.code).toBe("rate_limited");
    expect(error.httpStatus).toBe(429);
    expect(isSimulatedQuotaExhaustedError(error)).toBe(true);
    expect(
      isSimulatedQuotaExhaustedError(
        new SymposiumError("rate_limited", "Other rate limit"),
      ),
    ).toBe(false);
    expect(isSimulatedQuotaExhaustedError(new Error("quota"))).toBe(false);
  });

  it("carries safe additive cache metadata on job DTOs without payloads", () => {
    const base = {
      id: "91000000-0000-4000-8000-000000000001",
      state: "queued",
      operation: "observation",
      target: { type: "observation", id: "91000000-0000-4000-8000-000000000002" },
      result: null,
      safeErrorCode: null,
      retryable: false,
      updatedAt: "2026-12-20T10:00:00.000Z",
      createdAt: "2026-12-20T10:00:00.000Z",
      revisionId: null,
      attempt: 1,
      maxAttempts: 3,
    };
    const dto = parseContract(
      generationJobDtoSchema,
      { ...base, cacheStatus: "hit" },
      "job",
    );
    expect(dto.cacheStatus).toBe("hit");
    expect(isSimulatedProvenance({ source: "simulated-demo" })).toBe(true);
    expect(() =>
      parseContract(
        generationJobDtoSchema,
        { ...base, cacheStatus: "free-money" },
        "job",
      ),
    ).toThrow();
    expect(() =>
      parseContract(
        generationJobDtoSchema,
        { ...base, cacheStatus: "hit", cachedStage2: "leak" },
        "job",
      ),
    ).toThrow();
  });
});
