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
 *   SUPABASE_URL=<url> SUPABASE_SERVICE_ROLE_KEY=<key> node src/server/generation/worker/index.mjs
 *
 * Environment:
 *   SUPABASE_URL — Supabase REST API URL (service role)
 *   SUPABASE_SERVICE_ROLE_KEY — service role key for admin RPC access
 *   WORKER_ID — optional worker identity (default: random UUID)
 *   LEASE_MINUTES — lease duration (default: 30)
 *   POLL_INTERVAL_MS — poll interval (default: 2000)
 *   GROQ_TOKEN_BUDGET — max tokens per minute budget (default: 8000)
 */

import { createClient } from "@supabase/supabase-js";
import { GroqProvider } from "../../../server/ai/groq-provider.ts";
import { CredentialService } from "../../../server/account/credential-service.ts";
import * as fs from "node:fs";
import * as path from "node:path";

// Load .env.local for local development
function loadEnv() {
  const envPath = path.resolve(".env.local");
  if (!fs.existsSync(envPath)) return {};
  const env = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

const env = loadEnv();

const WORKER_ID = process.env.WORKER_ID ?? env.WORKER_ID ?? crypto.randomUUID();
const LEASE_MINUTES = parseInt(process.env.LEASE_MINUTES ?? env.LEASE_MINUTES ?? "30", 10);
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS ?? env.POLL_INTERVAL_MS ?? "2000", 10);
const GROQ_TOKEN_BUDGET = parseInt(process.env.GROQ_TOKEN_BUDGET ?? env.GROQ_TOKEN_BUDGET ?? "8000", 10);

const SUPABASE_URL =
  process.env.SUPABASE_URL ??
  env.SUPABASE_URL ??
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  env.SUPABASE_SERVICE_ROLE_KEY ??
  process.env.SUPABASE_SECRET_KEY ??
  env.SUPABASE_SECRET_KEY;

if (!process.env.GROQ_API_KEY && env.GROQ_API_KEY) {
  process.env.GROQ_API_KEY = env.GROQ_API_KEY;
}
const GROQ_API_KEY = process.env.GROQ_API_KEY;

let running = true;

process.on("SIGINT", () => {
  running = false;
});
process.on("SIGTERM", () => {
  running = false;
});

async function main() {
  if (!SUPABASE_URL) {
    console.error("[worker] SUPABASE_URL is required");
    process.exit(1);
  }

  if (!SERVICE_ROLE_KEY) {
    console.error("[worker] SUPABASE_SERVICE_ROLE_KEY is required");
    process.exit(1);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  console.log(
    `[worker] Worker ${WORKER_ID} started, polling every ${POLL_INTERVAL_MS}ms`
  );
  console.log(`[worker] Groq token budget: ${GROQ_TOKEN_BUDGET} TPM`);

  while (running) {
    try {
      const job = await claimJob(supabase);
      if (!job) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        continue;
      }

      console.log(
        `[worker] Claimed job ${job.id} (${job.operation}, attempt ${job.attempt}/${job.max_attempts})`
      );

      try {
        await processJob(supabase, job);
        console.log(`[worker] Job ${job.id} completed successfully`);
      } catch (error) {
        console.error(`[worker] Job ${job.id} failed:`, error);
        await handleJobFailure(supabase, job, error);
      }
    } catch (error) {
      console.error("[worker] Poll error:", error);
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  }

  console.log(`[worker] Worker ${WORKER_ID} stopped`);
}

async function claimJob(supabase) {
  const { data, error } = await supabase.schema('account_api').rpc("claim_generation_job", {
    p_workspace_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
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

async function processJob(supabase, job) {
  // Mark as generating with heartbeat
  await supabase.schema('account_api').rpc("heartbeat_generation_job", {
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

  let apiKey;
  try {
    apiKey = await credentialService.resolveCredentialKey("groq");
  } catch (error) {
    throw new Error(`Credential resolution failed: ${error}`);
  }

  const provider = new GroqProvider(apiKey, {
    defaultModel: job.request.model ?? "openai/gpt-oss-120b",
    maxTokens: job.request.maxTokens ?? 4096,
    temperature: job.request.temperature ?? 0.3,
    maxRetries: 3,
    tokenBudget: GROQ_TOKEN_BUDGET,
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  let usageSummary = null;

  try {
    const response = await provider.generate(
      {
        operation: job.request.operation,
        model: job.request.model ?? "openai/gpt-oss-120b",
        prompt: job.request.prompt,
        systemPrompt: job.request.systemPrompt,
        temperature: job.request.temperature,
        maxTokens: job.request.maxTokens,
        responseFormat: job.request.responseFormat ?? "json_object",
        requestId: `worker-${job.id}`,
      },
      controller.signal
    );

    clearTimeout(timeoutId);
    usageSummary = provider.getUsageSummary();

    // Validate and publish atomically through research_api RPCs
    await publishResult(supabase, job, response);

    // Mark job as succeeded
    await supabase.schema('account_api').rpc("release_generation_job", {
      p_job_id: job.id,
      p_lease_token: job.lease_token,
      p_new_state: "succeeded",
    });

    // Settle quota with actual token usage
    await supabase.schema('account_api').rpc("settle_quota", {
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

async function logUsage(supabase, job, usageSummary, response) {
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

async function publishResult(supabase, job, response) {
  // Parse and validate the generated content
  let parsed;
  try {
    parsed = JSON.parse(response.content);
  } catch (error) {
    throw new Error(`Generation result is not valid JSON: ${error}`);
  }

  // Determine entity type from job request
  const entityType = job.request.targetEntityType ?? "observation";
  const entityId = job.request.targetEntityId;

  // Stage 1 is always publishable; Stage 2 is locked until reveal
  const stage1 = parsed.stage1;

  // Publish research entry through research_api RPC
  // This creates an immutable revision with active revision pointer
  const { error: publishError } = await supabase.schema('research_api').rpc("publish_research_revision", {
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
  const cacheKey = `${job.operation}:${job.request.model ?? "openai/gpt-oss-120b"}:${job.request.language ?? "en"}:${job.request_hash}`;
  await supabase.from("generation_cache").upsert(
    {
      workspace_id: job.workspace_id,
      cache_key: cacheKey,
      operation: job.operation,
      artifact_entity_type: entityType,
      artifact_entity_id: entityId ?? null,
      created_at: new Date().toISOString(),
    },
    { onConflict: "workspace_id,cache_key" }
  );
}

async function handleJobFailure(supabase, job, error) {
  const err = error;
  const isRetryable =
    err.code === "rate_limited" ||
    err.code === "transient" ||
    err.message?.includes("Network failure") ||
    err.message?.includes("Credential resolution failed");

  const newState =
    isRetryable && job.attempt < job.max_attempts ? "retry_wait" : "failed";

  const safeErrorCode = isRetryable ? "retry_exhausted" : err.code ?? "internal";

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
