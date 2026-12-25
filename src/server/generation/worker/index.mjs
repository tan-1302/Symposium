/**
 * AI-03 — Durable generation worker.
 *
 * Persistent Node.js worker that processes generation jobs from
 * `private.generation_jobs` using lease-based coordination. Multiple workers
 * cannot process the same job (FOR UPDATE SKIP LOCKED + lease token).
 * Expired leases are recoverable; crashes don't permanently strand jobs.
 *
 * Credential resolution: uses CredentialService.resolveCredentialKey("groq")
 * with the job's requested_by userId. Personal credentials are preferred;
 * no silent sponsored fallback. Never exposes or logs the API key.
 *
 * Atomic publication: validates generated content, then publishes through
 * research_api RPCs with immutable revisions and active revision pointers.
 * Stage 2 content is locked until explicit reveal authorization.
 *
 * Usage accounting: records actual provider token usage to usage_logs.
 *
 * Usage:
 *   DATABASE_URL=<url> SUPABASE_SERVICE_ROLE_KEY=<key> node src/server/generation/worker/index.mjs
 *
 * Environment:
 *   DATABASE_URL — Supabase PostgreSQL connection (service role)
 *   SUPABASE_SERVICE_ROLE_KEY — service role key for admin RPC access
 *   WORKER_ID — optional worker identity (default: random UUID)
 *   LEASE_MINUTES — lease duration (default: 30)
 *   POLL_INTERVAL_MS — poll interval (default: 2000)
 *   GROQ_TOKEN_BUDGET — max tokens per minute budget (default: 8000)
 */

import { createClient } from "@supabase/supabase-js";
import { GroqProvider } from "@/server/ai/groq-provider";
import { CredentialService } from "@/server/account/credential-service";

const WORKER_ID = process.env.WORKER_ID ?? crypto.randomUUID();
const LEASE_MINUTES = parseInt(process.env.LEASE_MINUTES ?? "30", 10);
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS ?? "2000", 10);
const GROQ_TOKEN_BUDGET = parseInt(process.env.GROQ_TOKEN_BUDGET ?? "8000", 10);

let running = true;

process.on("SIGINT", () => {
  running = false;
});
process.on("SIGTERM", () => {
  running = false;
});

interface GenerationJob {
  id: string;
  workspace_id: string;
  requested_by: string;
  operation: string;
  request: Record<string, unknown>;
  request_hash: string;
  idempotency_key: string;
  target_entity_type: string | null;
  target_entity_id: string | null;
  state: string;
  attempt: number;
  max_attempts: number;
  run_after: string;
  lease_token: string | null;
  lease_until: string | null;
  cancellation_requested: boolean;
  safe_error_code: string | null;
  result_entity_type: string | null;
  result_entity_id: string | null;
  created_at: string;
  updated_at: string;
}

async function main() {
  const supabaseUrl = process.env.DATABASE_URL;
  if (!supabaseUrl) {
    console.error("[worker] DATABASE_URL is required");
    process.exit(1);
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    console.error("[worker] SUPABASE_SERVICE_ROLE_KEY is required");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  console.log(`[worker] Worker ${WORKER_ID} started, polling every ${POLL_INTERVAL_MS}ms`);
  console.log(`[worker] Groq token budget: ${GROQ_TOKEN_BUDGET} TPM`);

  while (running) {
    try {
      const job = await claimJob(supabase);
      if (!job) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        continue;
      }

      console.log(`[worker] Claimed job ${job.id} (${job.operation}, attempt ${job.attempt}/${job.max_attempts})`);

      try {
        await processJob(supabase, job as GenerationJob);
        console.log(`[worker] Job ${job.id} completed successfully`);
      } catch (error) {
        console.error(`[worker] Job ${job.id} failed:`, error);
        await handleJobFailure(supabase, job as GenerationJob, error);
      }
    } catch (error) {
      console.error("[worker] Poll error:", error);
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  }

  console.log(`[worker] Worker ${WORKER_ID} stopped`);
}

async function claimJob(supabase: Record<string, unknown>) {
  const { data, error } = await supabase.rpc("claim_generation_job", {
    p_workspace_id: null,
    p_worker_id: WORKER_ID,
    p_lease_minutes: LEASE_MINUTES,
  });

  if (error) {
    console.error("[worker] Claim error:", error);
    return null;
  }

  if (!data || data.length === 0) {
    return null;
  }

  return data[0];
}

async function processJob(
  supabase: Record<string, unknown>,
  job: GenerationJob,
): Promise<void> {
  // Mark as generating with heartbeat
  await supabase.rpc("heartbeat_generation_job", {
    p_job_id: job.id,
    p_lease_token: job.lease_token,
    p_lease_minutes: LEASE_MINUTES,
  });

  // Resolve credential through CredentialService (personal preferred, no silent
  // sponsored fallback). Never logs or returns the key.
  const credentialService = new CredentialService({
    supabase,
    userId: job.requested_by,
  });

  let apiKey: string;
  try {
    apiKey = await credentialService.resolveCredentialKey("groq");
  } catch (error) {
    throw new Error(`Credential resolution failed: ${error}`);
  }

  const provider = new GroqProvider(apiKey, {
    defaultModel: (job.request.model as string) ?? "openai/gpt-oss-120b",
    maxTokens: (job.request.maxTokens as number) ?? 4096,
    temperature: (job.request.temperature as number) ?? 0.3,
    maxRetries: 3,
    tokenBudget: GROQ_TOKEN_BUDGET,
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  let usageSummary: { totalTokens: number; totalRequests: number; budgetRemaining: number } | null = null;

  try {
    const response = await provider.generate(
      {
        operation: job.request.operation as string,
        model: (job.request.model as string) ?? "openai/gpt-oss-120b",
        prompt: job.request.prompt as string,
        systemPrompt: job.request.systemPrompt as string | undefined,
        temperature: job.request.temperature as number | undefined,
        maxTokens: job.request.maxTokens as number | undefined,
        responseFormat: (job.request.responseFormat as string) ?? "json_object",
        requestId: `worker-${job.id}`,
      },
      controller.signal,
    );

    clearTimeout(timeoutId);
    usageSummary = provider.getUsageSummary();

    // Validate and publish atomically through research_api RPCs
    await publishResult(supabase, job, response);

    // Mark job as succeeded
    await supabase.rpc("release_generation_job", {
      p_job_id: job.id,
      p_lease_token: job.lease_token,
      p_new_state: "succeeded",
    });

    // Settle quota with actual token usage
    await supabase.rpc("settle_quota", {
      p_user_id: job.requested_by,
      p_job_id: job.id,
      p_settled_units: usageSummary ? usageSummary.totalTokens : 10,
    });

    // Log actual usage
    await logUsage(supabase, job, usageSummary, response);

  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
}

async function logUsage(
  supabase: Record<string, unknown>,
  job: GenerationJob,
  usageSummary: { totalTokens: number; totalRequests: number; budgetRemaining: number } | null,
  response: { model: string; usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } },
): Promise<void> {
  await supabase.from("usage_logs").insert({
    workspace_id: job.workspace_id,
    user_id: job.requested_by,
    job_id: job.id,
    attempt_id: job.attempt,
    provider: "groq",
    model: response.model,
    input_tokens: response.usage?.promptTokens ?? 0,
    output_tokens: response.usage?.completionTokens ?? 0,
    total_tokens: response.usage?.totalTokens ?? 0,
    charge_status: "pending",
  });
}

async function publishResult(
  supabase: Record<string, unknown>,
  job: GenerationJob,
  response: { model: string; usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number }; content: string },
): Promise<void> {
  // Parse and validate the generated content
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(response.content) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`Generation result is not valid JSON: ${error}`);
  }

  // Determine entity type from job request
  const entityType = job.request.targetEntityType ?? "observation";
  const entityId = job.request.targetEntityId;

  // Stage 1 is always publishable; Stage 2 is locked until reveal
  const stage1 = parsed.stage1;
  void parsed.stage2;

  // Publish research entry through research_api RPC
  // This creates an immutable revision with active revision pointer
  const { error: publishError } = await supabase.rpc("publish_research_revision", {
    p_entity_type: entityType,
    p_entity_id: entityId,
    p_type: "investigation",
    p_content: {
      stage1,
      stage2: null, // Stage 2 locked until reveal
      sources: parsed.sources ?? [],
      title: parsed.title,
      safeSummary: parsed.safeSummary,
    },
    p_source_metadata: {
      provider: "groq",
      model: response.model,
      usage: response.usage,
      generatedAt: new Date().toISOString(),
    },
  });

  if (publishError) {
    throw new Error(`Research publication failed: ${publishError.message}`);
  }

  // Store cache entry for the generated artifact
  const cacheKey = `${job.operation}:${(job.request.model as string) ?? "openai/gpt-oss-120b"}:${(job.request.language as string) ?? "en"}:${job.request_hash}`;
  await supabase.from("generation_cache").upsert({
    workspace_id: job.workspace_id,
    cache_key: cacheKey,
    operation: job.operation,
    artifact_entity_type: entityType as "observation" | "connection",
    artifact_entity_id: entityId ?? null,
    created_at: new Date().toISOString(),
  }, { onConflict: "workspace_id,cache_key" });
}

async function handleJobFailure(
  supabase: Record<string, unknown>,
  job: GenerationJob,
  error: unknown,
): Promise<void> {
  const err = error as { code?: string; message?: string };
  const isRetryable =
    err.code === "rate_limited" ||
    err.code === "transient" ||
    err.message?.includes("Network failure") ||
    err.message?.includes("Credential resolution failed");

  const newState = isRetryable && job.attempt < job.max_attempts
    ? "retry_wait"
    : "failed";

  const safeErrorCode = isRetryable
    ? "retry_exhausted"
    : (err.code ?? "internal");

  await supabase.rpc("release_generation_job", {
    p_job_id: job.id,
    p_lease_token: job.lease_token,
    p_new_state: newState,
    p_safe_error_code: safeErrorCode,
  });

  if (newState === "retry_wait") {
    const backoffMs = Math.pow(2, job.attempt) * 1000;
    await supabase
      .from("generation_jobs")
      .update({ run_after: new Date(Date.now() + backoffMs).toISOString() })
      .eq("id", job.id);
  }

  await supabase.rpc("release_quota", {
    p_user_id: job.requested_by,
    p_job_id: job.id,
  });
}

main().catch((error) => {
  console.error("[worker] Fatal:", error);
  process.exit(1);
});
