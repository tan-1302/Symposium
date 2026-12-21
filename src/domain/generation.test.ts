import { describe, expect, it } from "vitest";

import { parseContract, SymposiumError } from "@/domain/contracts";
import {
  createGenerationJobInputSchema,
  generationJobDtoSchema,
  isGenerationJobActive,
  isGenerationJobAdvancing,
  isGenerationJobTerminal,
  isSimulatedProvenance,
  nextGenerationJobState,
} from "@/domain/generation";
import { revisionSummarySchema } from "@/domain/research";

const jobId = "91000000-0000-4000-8000-000000000001";
const targetId = "91000000-0000-4000-8000-000000000002";
const timestamp = "2026-12-20T10:00:00.000Z";

describe("FE-06 generation contracts", () => {
  it("defines a deterministic happy-path state machine using approved job states", () => {
    expect(nextGenerationJobState("queued")).toBe("retrieving");
    expect(nextGenerationJobState("retrieving")).toBe("generating");
    expect(nextGenerationJobState("generating")).toBe("validating");
    expect(nextGenerationJobState("validating")).toBe("publishing");
    expect(nextGenerationJobState("publishing")).toBe("succeeded");
    expect(nextGenerationJobState("succeeded")).toBeNull();
    expect(nextGenerationJobState("failed")).toBeNull();
    expect(nextGenerationJobState("cancelled")).toBeNull();
    expect(nextGenerationJobState("retry_wait")).toBeNull();

    expect(isGenerationJobActive("retry_wait")).toBe(true);
    expect(isGenerationJobActive("succeeded")).toBe(false);
    expect(isGenerationJobAdvancing("retry_wait")).toBe(false);
    expect(isGenerationJobAdvancing("publishing")).toBe(true);
    expect(isGenerationJobTerminal("cancelled")).toBe(true);
  });

  it("validates generation requests strictly", () => {
    const valid = parseContract(
      createGenerationJobInputSchema,
      {
        operation: "observation",
        target: { type: "observation", id: targetId },
        expectedEntityVersion: 1,
      },
      "request",
    );
    expect(valid.operation).toBe("observation");

    expect(() =>
      parseContract(
        createGenerationJobInputSchema,
        {
          operation: "observation",
          target: { type: "observation", id: "not-a-uuid" },
        },
        "request",
      ),
    ).toThrow(SymposiumError);
    expect(() =>
      parseContract(
        createGenerationJobInputSchema,
        {
          operation: "invent_provider_call",
          target: { type: "observation", id: targetId },
        },
        "request",
      ),
    ).toThrow();
    expect(() =>
      parseContract(
        createGenerationJobInputSchema,
        {
          operation: "observation",
          target: { type: "observation", id: targetId },
          unknownField: true,
        },
        "request",
      ),
    ).toThrow();
  });

  it("keeps job DTOs safe metadata only and strict", () => {
    const dto = parseContract(
      generationJobDtoSchema,
      {
        id: jobId,
        state: "generating",
        operation: "connection",
        target: { type: "connection", id: targetId },
        result: null,
        safeErrorCode: null,
        retryable: false,
        updatedAt: timestamp,
        createdAt: timestamp,
        revisionId: null,
        attempt: 1,
        maxAttempts: 3,
      },
      "job",
    );
    expect(dto.state).toBe("generating");

    expect(() =>
      parseContract(
        generationJobDtoSchema,
        {
          id: jobId,
          state: "generating",
          operation: "connection",
          target: { type: "connection", id: targetId },
          result: null,
          safeErrorCode: null,
          retryable: false,
          updatedAt: timestamp,
          createdAt: timestamp,
          revisionId: null,
          attempt: 1,
          maxAttempts: 3,
          stage2: { content: "leaked" },
        },
        "job",
      ),
    ).toThrow();
    expect(() =>
      parseContract(
        generationJobDtoSchema,
        {
          id: jobId,
          state: "complete",
          operation: "connection",
          target: { type: "connection", id: targetId },
          result: null,
          safeErrorCode: null,
          retryable: false,
          updatedAt: timestamp,
          createdAt: timestamp,
          revisionId: null,
          attempt: 1,
          maxAttempts: 3,
        },
        "job",
      ),
    ).toThrow();
  });

  it("identifies simulated provenance without mislabelling real providers", () => {
    expect(isSimulatedProvenance({ source: "simulated-demo" })).toBe(true);
    expect(isSimulatedProvenance({ source: "synthetic-demo" })).toBe(true);
    expect(isSimulatedProvenance({ source: "groq" })).toBe(false);
    expect(isSimulatedProvenance(null)).toBe(false);
  });

  it("keeps additive revision summary metadata backwards compatible", () => {
    const base = parseContract(
      revisionSummarySchema,
      {
        id: jobId,
        revisionNo: 1,
        schemaVersion: 1,
        createdAt: timestamp,
        stage1Available: true,
        stage2State: "locked",
      },
      "summary",
    );
    expect(base.provenance).toBeUndefined();
    expect(base.memberSnapshot).toBeUndefined();

    const extended = parseContract(
      revisionSummarySchema,
      {
        ...base,
        provenance: { source: "simulated-demo", generator: "deterministic-fixtures" },
        memberSnapshot: {
          memberIds: [targetId, "91000000-0000-4000-8000-000000000003"],
          inputVersions: { [targetId]: 1 },
        },
      },
      "summary",
    );
    expect(extended.provenance?.source).toBe("simulated-demo");
    expect(extended.memberSnapshot?.memberIds).toHaveLength(2);
  });
});
