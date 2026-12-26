import { describe, expect, it } from "vitest";

import { HttpClient } from "@/adapters/http/http-client";
import { HttpGenerationRepository } from "@/adapters/http/generation-repository";
import { HttpLearningRepository } from "@/adapters/http/learning-repository";
import {
  TEST_IDS,
  TEST_NOW,
  createHttpTestBackend,
} from "@/adapters/http/testing/http-test-backend";

function setup() {
  const backend = createHttpTestBackend();
  backend.activeUserId = TEST_IDS.regularUser;
  const client = new HttpClient({
    baseUrl: backend.baseUrl,
    fetchImpl: backend.fetchImpl,
    retryDelayMs: 0,
    timeoutMs: 1_000,
  });
  return {
    backend,
    client,
    generation: new HttpGenerationRepository(client),
  };
}

function grantPersonalGroqCredential(backend: ReturnType<typeof createHttpTestBackend>) {
  backend.credentials.get(TEST_IDS.regularUser)?.set("groq", {
    maskedSuffix: "…1234",
    updatedAt: TEST_NOW,
  });
}

const observationRef = {
  type: "observation" as const,
  id: TEST_IDS.observationOne,
};

const baseInput = {
  operation: "observation" as const,
  target: observationRef,
  expectedEntityVersion: 1,
  prompt: "Thin-film interference in soap bubbles",
  model: "openai/gpt-oss-120b",
  language: "en",
  providerMode: "byok" as const,
};

describe("FE-12B live generation HTTP adapter", () => {
  it("reports authoritative availability, limits and worker observability", async () => {
    const { backend, generation } = setup();
    grantPersonalGroqCredential(backend);

    const availability = await generation.getAvailability();
    const groq = availability.providers.find((item) => item.provider === "groq");
    expect(groq).toMatchObject({
      provider: "groq",
      available: true,
      source: "personal",
      generationAvailable: true,
      generationReason: null,
      personalConfigured: true,
    });
    expect(availability.defaultProvider).toBe("groq");
    expect(availability.defaultModel).toBe("openai/gpt-oss-120b");
    expect(availability.supportedModels).toContain("openai/gpt-oss-120b");
    expect(availability.providers.map((item) => item.provider)).toEqual(["groq"]);
    expect(availability.usage.liveUsageAvailable).toBe(false);
    const groqLimit = availability.usage.limits.find(
      (limit) => limit.provider === "groq",
    );
    expect(groqLimit).toMatchObject({ enabled: true, dailyUnits: 60 });
    expect(availability.worker.observable).toBe(false);
    expect(
      backend.requests.some(
        (request) => request.method === "GET" && request.path === "/ai/availability",
      ),
    ).toBe(true);
  });

  it("never silently converts sponsored-only access into generation availability", async () => {
    const { backend, generation } = setup();
    backend.grants.set(`${TEST_IDS.regularUser}:groq`, {
      userId: TEST_IDS.regularUser,
      provider: "groq",
      active: true,
      dailyUnits: 50,
      monthlyUnits: 500,
      concurrencyLimit: 2,
      version: 1,
      updatedAt: TEST_NOW,
    });
    backend.adminCredentials.set("groq", {
      maskedSuffix: "…9999",
      updatedAt: TEST_NOW,
      version: 1,
    });

    const availability = await generation.getAvailability();
    const groq = availability.providers.find((item) => item.provider === "groq");
    expect(groq).toMatchObject({
      available: true,
      source: "sponsored",
      generationAvailable: false,
      generationReason: "sponsored_generation_unavailable",
      personalConfigured: false,
    });
  });

  it("requires a personal credential for generation and fails closed when unauthenticated", async () => {
    const { backend, generation } = setup();
    const unavailable = await generation.getAvailability();
    const groq = unavailable.providers.find((item) => item.provider === "groq");
    expect(groq?.generationAvailable).toBe(false);
    expect(groq?.generationReason).toBe("sponsorship_not_active");
    expect(groq?.personalConfigured).toBe(false);

    backend.activeUserId = null;
    await expect(generation.getAvailability()).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("creates durable jobs, sends idempotency headers and never returns prompt or Stage 2 content", async () => {
    const { backend, generation } = setup();
    grantPersonalGroqCredential(backend);

    const job = await generation.createJob(baseInput, {
      idempotencyKey: "generation:fe12b:0001",
    });
    expect(job).toMatchObject({
      state: "queued",
      operation: "observation",
      target: observationRef,
      result: null,
      attempt: 1,
      maxAttempts: 3,
    });
    expect(job.createdAt).toBe(TEST_NOW);

    const createRequest = backend.requests.find(
      (request) =>
        request.method === "POST" && request.path === "/generation-jobs",
    );
    expect(createRequest?.headers["idempotency-key"]).toBe(
      "generation:fe12b:0001",
    );
    expect(createRequest?.body).toMatchObject({
      operation: "observation",
      model: "openai/gpt-oss-120b",
      prompt: baseInput.prompt,
      targetEntityType: "observation",
      targetEntityId: TEST_IDS.observationOne,
      language: "en",
      providerMode: "byok",
    });

    const duplicate = await generation.createJob(baseInput, {
      idempotencyKey: "generation:fe12b:0001",
    });
    expect(duplicate.id).toBe(job.id);

    const fetched = await generation.getJob(job.id);
    expect(fetched.id).toBe(job.id);
    expect(JSON.stringify(fetched)).not.toContain(baseInput.prompt);
    expect(JSON.stringify(fetched)).not.toContain("STAGE2_REVEAL_CANARY");

    const listed = await generation.listJobs({ target: observationRef });
    expect(listed.map((item) => item.id)).toContain(job.id);
  });

  it("rejects unsupported operations and sponsored requests without calling a provider", async () => {
    const { backend, generation } = setup();
    grantPersonalGroqCredential(backend);

    await expect(
      generation.createJob(
        { ...baseInput, operation: "enrich_self" },
        { idempotencyKey: "generation:fe12b:unsupported" },
      ),
    ).rejects.toMatchObject({ code: "unsupported" });

    const before = backend.requests.length;
    await expect(
      generation.createJob(
        { ...baseInput, providerMode: "sponsored" },
        { idempotencyKey: "generation:fe12b:sponsored" },
      ),
    ).rejects.toMatchObject({ code: "unsupported" });
    expect(backend.requests.length).toBe(before);

    await expect(
      generation.createJob(
        { ...baseInput, prompt: undefined },
        { idempotencyKey: "generation:fe12b:no-prompt" },
      ),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("cancels active jobs, retries failed or cancelled jobs and enforces attempt limits", async () => {
    const { backend, generation } = setup();
    grantPersonalGroqCredential(backend);
    const created = await generation.createJob(baseInput, {
      idempotencyKey: "generation:fe12b:lifecycle",
    });

    const cancelled = await generation.cancelJob(created.id);
    expect(cancelled.state).toBe("cancelled");
    expect(cancelled.retryable).toBe(true);
    await expect(generation.cancelJob(created.id)).rejects.toMatchObject({
      code: "not_found",
    });

    const retried = await generation.retryJob(created.id);
    expect(retried.state).toBe("queued");
    expect(retried.safeErrorCode).toBeNull();

    const stored = backend.generationJobs.get(created.id);
    expect(stored).toBeDefined();
    stored!.state = "failed";
    stored!.safeErrorCode = "transient";
    stored!.attempt = 1;
    const failed = await generation.getJob(created.id);
    expect(failed).toMatchObject({
      state: "failed",
      safeErrorCode: "transient",
      retryable: true,
    });

    stored!.attempt = stored!.maxAttempts;
    const exhausted = await generation.getJob(created.id);
    expect(exhausted.retryable).toBe(false);
    await expect(generation.retryJob(created.id)).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("returns cache-hit responses only for reusable operations and bypasses them on refresh", async () => {
    const { backend, generation } = setup();
    grantPersonalGroqCredential(backend);
    backend.generationCacheTarget = observationRef;

    const cached = await generation.createJob(
      { ...baseInput, operation: "observation" },
      { idempotencyKey: "generation:fe12b:cache-hit-1" },
    );
    expect(cached).toMatchObject({
      state: "succeeded",
      result: observationRef,
      cacheStatus: "hit",
    });

    const refreshed = await generation.createJob(
      { ...baseInput, operation: "refresh" },
      { idempotencyKey: "generation:fe12b:cache-hit-2" },
    );
    expect(refreshed.state).toBe("queued");
    expect(refreshed.cacheStatus).toBeUndefined();
  });

  it("keeps complete Stage 2 content hidden until explicit reveal", async () => {
    const { client } = setup();
    const learning = new HttpLearningRepository(client);

    const locked = await learning.getLearning(observationRef);
    expect(locked.stage2).toEqual({
      state: "locked",
      revisionId: TEST_IDS.revision,
    });
    expect(JSON.stringify(locked)).not.toContain("STAGE2_REVEAL_CANARY");

    const revealed = await learning.reveal(observationRef, TEST_IDS.revision);
    expect(revealed.stage2.state).toBe("revealed");
    expect(JSON.stringify(revealed)).toContain("STAGE2_REVEAL_CANARY");
  });
});
