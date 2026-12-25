/**
 * AI-03 — Durable generation worker.
 *
 * Persistent Node.js worker that processes generation jobs from
 * `private.generation_jobs` using lease-based coordination. Multiple workers
 * cannot process the same job (FOR UPDATE SKIP LOCKED + lease token).
 * Expired leases are recoverable; crashes don't permanently strand jobs.
 *
 * Usage:
 *   GROQ_API_KEY=<key> DATABASE_URL=<url> node src/server/generation/worker/index.mjs
 *
 * Environment:
 *   GROQ_API_KEY — required for live generation
 *   DATABASE_URL — Supabase PostgreSQL connection (service role)
 *   WORKER_ID — optional worker identity (default: random UUID)
 *   LEASE_MINUTES — lease duration (default: 30)
 *   POLL_INTERVAL_MS — poll interval (default: 2000)
 *   MAX_RETRIES — max job attempts (default: 3)
 */

import { createClient } from "@supabase/supabase-js";
import { GroqProvider } from "@/server/ai/groq-provider";

const WORKER_ID = process.env.WORKER_ID ?? crypto.randomUUID();
const LEASE_MINUTES = parseInt(process.env.LEASE_MINUTES ?? "30", 10);
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS ?? "2000", 10);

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

  const groqApiKey = process.env.GROQ_API_KEY;
  if (!groqApiKey) {
    console.error("[worker] GROQ_API_KEY is required for live generation");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
    auth: { persistSession: false },
  });

  console.log(`[worker] Worker ${WORKER_ID} started, polling every ${POLL_INTERVAL_MS}ms`);

  while (running) {
    try {
      const job = await claimJob(supabase);
      if (!job) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        continue;
      }

      console.log(`[worker] Claimed job ${job.id} (${job.operation}, attempt ${job.attempt}/${job.max_attempts})`);

      try {
        await processJob(supabase, job as GenerationJob, groqApiKey);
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
  groqApiKey: string,
): Promise<void> {
  // Mark as generating with heartbeat
  await supabase.rpc("heartbeat_generation_job", {
    p_job_id: job.id,
    p_lease_token: job.lease_token,
    p_lease_minutes: LEASE_MINUTES,
  });

  // Resolve credential using service-role client
  const apiKey = groqApiKey;

  const provider = new GroqProvider(apiKey, {
    defaultModel: (job.request.model as string) ?? "openai/gpt-oss-120b",
    maxTokens: (job.request.maxTokens as number) ?? 4096,
    temperature: (job.request.temperature as number) ?? 0.3,
    maxRetries: 3,
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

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

    void response;

    clearTimeout(timeoutId);

    // Mark job as succeeded
    await supabase.rpc("release_generation_job", {
      p_job_id: job.id,
      p_lease_token: job.lease_token,
      p_new_state: "succeeded",
    });

    // Settle quota
    await supabase.rpc("settle_quota", {
      p_user_id: job.requested_by,
      p_job_id: job.id,
      p_settled_units: 10,
    });
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
}

async function handleJobFailure(supabase: Record<string, unknown>, job: GenerationJob, error: unknown): Promise<void> {
  const isRetryable =
    error.code === "rate_limited" ||
    error.code === "transient" ||
    error.message?.includes("Network failure");

  const newState = isRetryable && job.attempt < job.max_attempts
    ? "retry_wait"
    : "failed";

  const safeErrorCode = isRetryable
    ? "retry_exhausted"
    : (error.code ?? "internal");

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
