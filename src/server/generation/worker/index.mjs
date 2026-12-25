/**
 * AI-03 — Durable generation worker.
 *
 * Persistent Node.js worker that processes generation jobs from
 * `private.generation_jobs` using lease-based coordination. Multiple workers
 * cannot process the same job (FOR UPDATE SKIP LOCKED + lease token). Expired
 * leases and retry_wait jobs are reclaimed safely.
 *
 * Credential resolution: uses CredentialService.resolveCredentialKey("groq")
 * with the job's requested_by userId. Only personal credentials are accepted;
 * sponsored fallback is never selected silently. Never exposes or logs keys.
 *
 * Publication: validated Stage 1 + complete Stage 2 are published together
 * through the service-role publication RPC, which atomically locks the job,
 * verifies the lease/cancellation state, publishes an immutable revision,
 * marks the job succeeded, settles quota and records actual usage. Stage 2
 * content is stored durably and only the reveal projection can disclose it.
 *
 * Run with tsx (the server TS modules use path aliases and parameter
 * properties that Node's strip-only TypeScript loader cannot execute):
 *   npx tsx src/server/generation/worker/index.mjs
 *
 * Environment:
 *   SUPABASE_URL / SYMPOSIUM_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY / SYMPOSIUM_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY
 *   CREDENTIAL_ENCRYPTION_KEYS   — server credential key ring
 *   CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION
 *   LEASE_MINUTES                — lease duration (default 30)
 *   POLL_INTERVAL_MS             — poll interval (default 2000)
 *   GROQ_TOKEN_BUDGET            — max tokens per minute budget (default 8000)
 */

import { createClient } from "@supabase/supabase-js";
import * as fs from "node:fs";
import * as path from "node:path";

import { GroqProvider, isSupportedGroqModel } from "../../../server/ai/groq-provider.ts";
import { generateConnection, generateObservation } from "../../../server/ai/structured-generation.ts";
import { AI_PROMPT_VERSION } from "../../../server/ai/prompts.ts";
import { CredentialService } from "../../../server/account/credential-service.ts";

function readDotEnvLocal() {
  const envPath = path.resolve(".env.local");
  if (!fs.existsSync(envPath)) return {};
  const parsed = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith("\"") && value.endsWith("\"")) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }
  return parsed;
}

const dotenv = readDotEnvLocal();
for (const key of [
  "SUPABASE_URL",
  "SYMPOSIUM_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SYMPOSIUM_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "CREDENTIAL_ENCRYPTION_KEYS",
  "CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION",
  "WORKER_ID",
  "LEASE_MINUTES",
  "POLL_INTERVAL_MS",
  "GROQ_TOKEN_BUDGET",
]) {
  if (!process.env[key] && dotenv[key]) {
    process.env[key] = dotenv[key];
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const WORKER_ID =
  process.env.WORKER_ID && UUID_PATTERN.test(process.env.WORKER_ID)
    ? process.env.WORKER_ID
    : crypto.randomUUID();
const LEASE_MINUTES = parsePositiveInt(process.env.LEASE_MINUTES, 30);
const POLL_INTERVAL_MS = parsePositiveInt(process.env.POLL_INTERVAL_MS, 2000);
const GROQ_TOKEN_BUDGET = parsePositiveInt(process.env.GROQ_TOKEN_BUDGET, 8000);

const SUPABASE_URL =
  process.env.SUPABASE_URL ??
  process.env.SYMPOSIUM_SUPABASE_URL ??
  process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  process.env.SYMPOSIUM_SERVICE_ROLE_KEY ??
  process.env.SUPABASE_SECRET_KEY;

const HEARTBEAT_INTERVAL_MS = Math.max(10_000, Math.floor((LEASE_MINUTES * 60_000) / 3));

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function firstRow(data) {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let running = true;
process.on("SIGINT", () => {
  running = false;
});
process.on("SIGTERM", () => {
  running = false;
});

class WorkerFailure extends Error {
  constructor(code, retryable = false) {
    super(code);
    this.name = "WorkerFailure";
    this.code = code;
    this.retryable = retryable;
  }
}

function mapClaimedJob(row) {
  return {
    id: row.job_id,
    workspaceId: row.workspace_id,
    requestedBy: row.requested_by,
    operation: row.operation,
    request: row.request ?? {},
    requestHash: row.request_hash,
    targetEntityType: row.target_entity_type,
    targetEntityId: row.target_entity_id,
    attempt: row.attempt,
    maxAttempts: row.max_attempts,
    leaseToken: row.lease_token,
  };
}

function accountRpc(supabase, fn, args) {
  return supabase.schema("account_api").rpc(fn, args);
}

async function claimJob(supabase) {
  const { data, error } = await accountRpc(supabase, "claim_generation_job", {
    p_workspace_id: null,
    p_worker_id: WORKER_ID,
    p_lease_minutes: LEASE_MINUTES,
  });
  if (error) {
    console.error("[worker] claim failed:", error.code ?? "rpc_error");
    return null;
  }
  const row = firstRow(data);
  return row ? mapClaimedJob(row) : null;
}

async function heartbeat(supabase, job) {
  await accountRpc(supabase, "heartbeat_generation_job", {
    p_job_id: job.id,
    p_lease_token: job.leaseToken,
    p_lease_minutes: LEASE_MINUTES,
  });
}

async function isJobActive(supabase, job) {
  const { data, error } = await accountRpc(supabase, "is_generation_job_active", {
    p_job_id: job.id,
    p_lease_token: job.leaseToken,
  });
  if (error) return false;
  return data === true;
}

async function getTarget(supabase, job, request) {
  if (!job.targetEntityType || !job.targetEntityId) {
    throw new WorkerFailure("invalid_request", false);
  }
  const { data, error } = await accountRpc(supabase, "get_generation_target", {
    p_workspace_id: job.workspaceId,
    p_entity_type: job.targetEntityType,
    p_entity_id: job.targetEntityId,
  });
  if (error) throw new WorkerFailure("target_unavailable", false);
  if (!data || typeof data !== "object") {
    throw new WorkerFailure("target_unavailable", false);
  }
  const expectedKind = job.targetEntityType === "observation" ? "standard" : "structured";
  if (data.kind !== expectedKind) {
    throw new WorkerFailure("target_invalid", false);
  }
  if (data.status === "archived") {
    throw new WorkerFailure("target_archived", false);
  }
  if (
    request.expectedEntityVersion !== undefined &&
    request.expectedEntityVersion !== null &&
    Number.isInteger(request.expectedEntityVersion) &&
    data.version !== request.expectedEntityVersion
  ) {
    throw new WorkerFailure("target_changed", false);
  }
  if (
    job.targetEntityType === "connection" &&
    (!Array.isArray(data.memberIds) || data.memberIds.length < 2)
  ) {
    throw new WorkerFailure("target_invalid", false);
  }
  return data;
}

function buildTopic(prompt, target) {
  const source = typeof prompt === "string" && prompt.trim().length > 0
    ? prompt.trim()
    : [target.title, target.safeSummary].filter(Boolean).join("\n\n");
  return source.slice(0, 20_000);
}

function buildMemberSummaries(target) {
  return (Array.isArray(target.members) ? target.members : []).map((member) => {
    const summary = typeof member.safeSummary === "string" ? member.safeSummary.trim() : "";
    return summary ? `${member.title}: ${summary}` : String(member.title ?? "Untitled");
  });
}

function buildCacheKey(job, request) {
  return `${job.operation}:${request.model}:${request.language ?? "en"}:${request.targetEntityId ?? "none"}:${request.expectedEntityVersion ?? 0}:${job.requestHash}`;
}

function classifyFailure(error) {
  if (error instanceof WorkerFailure) {
    return { code: error.code, retryable: error.retryable };
  }
  const directCode = typeof error?.code === "string" ? error.code : null;
  const causeCode = typeof error?.cause?.code === "string" ? error.cause.code : null;
  const providerCode =
    directCode && directCode !== "internal" ? directCode : causeCode ?? directCode;
  if (providerCode === "rate_limited" || providerCode === "transient") {
    return { code: providerCode, retryable: true };
  }
  if (providerCode === "unauthenticated" || providerCode === "forbidden") {
    return { code: "credential_unavailable", retryable: false };
  }
  if (providerCode === "validation") {
    return { code: "invalid_content", retryable: false };
  }
  if (providerCode === "invalid_request" || providerCode === "unsupported") {
    return { code: "invalid_request", retryable: false };
  }
  const message = typeof error?.message === "string" ? error.message : "";
  if (message.includes("no longer active") || message.includes("job_inactive")) {
    return { code: "cancelled", retryable: false };
  }
  if (message.includes("generation failed after")) {
    return { code: "invalid_content", retryable: false };
  }
  if (providerCode === "internal") {
    return { code: "internal", retryable: false };
  }
  return { code: "internal", retryable: false };
}

async function finalizeFailure(supabase, job, code, retryable) {
  const active = await isJobActive(supabase, job);
  if (!active) return;
  const canRetry = retryable && job.attempt < job.maxAttempts;
  const state = canRetry ? "retry_wait" : "failed";
  const runAfter = canRetry
    ? new Date(Date.now() + Math.min(60_000, 1000 * 2 ** Math.max(0, job.attempt - 1))).toISOString()
    : null;
  const { error } = await accountRpc(supabase, "finalize_generation_job", {
    p_job_id: job.id,
    p_lease_token: job.leaseToken,
    p_new_state: state,
    p_safe_error_code: code,
    p_run_after: runAfter,
  });
  if (error) {
    console.error("[worker] finalize failed:", error.code ?? "rpc_error");
    return;
  }
  console.error(`[worker] job ${job.id} ${state}: ${code}`);
}

async function processJob(supabase, job) {
  let heartbeatTimer = null;
  try {
    if (!(await isJobActive(supabase, job))) return;

    heartbeatTimer = setInterval(() => {
      void heartbeat(supabase, job).catch(() => undefined);
    }, HEARTBEAT_INTERVAL_MS);

    const request = job.request ?? {};
    if (request.providerMode === "sponsored") {
      throw new WorkerFailure("sponsored_unavailable", false);
    }
    const model =
      typeof request.model === "string" && isSupportedGroqModel(request.model)
        ? request.model
        : null;
    if (!model) {
      throw new WorkerFailure("invalid_request", false);
    }
    if (typeof request.prompt !== "string" || request.prompt.trim().length === 0) {
      throw new WorkerFailure("invalid_request", false);
    }

    const target = await getTarget(supabase, job, request);

    let apiKey;
    try {
      const credentialService = new CredentialService({
        supabase,
        userId: job.requestedBy,
        serviceClient: supabase,
      });
      apiKey = await credentialService.resolveCredentialKey("groq");
    } catch {
      throw new WorkerFailure("credential_unavailable", false);
    }

    if (!(await isJobActive(supabase, job))) return;

    const provider = new GroqProvider(apiKey, { tokenBudget: GROQ_TOKEN_BUDGET });
    let lastUsage = null;
    let lastModel = model;
    const capturingProvider = {
      name: provider.name,
      async generate(generationRequest, signal) {
        const response = await provider.generate(generationRequest, signal);
        lastUsage = response.usage ?? null;
        lastModel = response.model ?? generationRequest.model;
        return response;
      },
    };

    const tokensBefore = provider.getUsageSummary().totalTokens;
    const topic = buildTopic(request.prompt, target);
    let stage1;
    let stage2;

    if (job.targetEntityType === "connection") {
      const result = await generateConnection(
        { provider: capturingProvider, model, maxRepairAttempts: 1 },
        topic,
        [...target.memberIds],
        buildMemberSummaries(target),
      );
      stage1 = result.stage1;
      stage2 = result.stage2;
    } else {
      const result = await generateObservation(
        { provider: capturingProvider, model, maxRepairAttempts: 1 },
        { topic },
      );
      stage1 = result.stage1;
      stage2 = result.stage2;
    }

    const tokensAfter = provider.getUsageSummary().totalTokens;
    const tokenDelta = Math.max(0, tokensAfter - tokensBefore);
    const inputTokens = Number.isInteger(lastUsage?.promptTokens)
      ? Math.max(0, lastUsage.promptTokens)
      : 0;
    const outputTokens = Number.isInteger(lastUsage?.completionTokens)
      ? Math.max(0, lastUsage.completionTokens)
      : 0;
    const reportedTotal = Number.isInteger(lastUsage?.totalTokens)
      ? Math.max(0, lastUsage.totalTokens)
      : inputTokens + outputTokens;
    const totalTokens = tokenDelta > 0 ? tokenDelta : reportedTotal;
    const settledUnits = totalTokens > 0 ? totalTokens : 10;

    const { data: publicationData, error: publicationError } = await accountRpc(
      supabase,
      "publish_generated_research",
      {
        p_job_id: job.id,
        p_lease_token: job.leaseToken,
        p_workspace_id: job.workspaceId,
        p_entity_type: job.targetEntityType,
        p_entity_id: job.targetEntityId,
        p_stage1: stage1,
        p_stage2: stage2,
        p_provenance: {
          source: "groq",
          model: lastModel,
          promptVersion: AI_PROMPT_VERSION,
          pipeline: "ai-03-worker",
        },
        p_provider: "groq",
        p_model: lastModel,
        p_prompt_version: AI_PROMPT_VERSION,
        p_schema_version: 1,
        p_created_by: job.requestedBy,
        p_settled_units: settledUnits,
        p_usage: {
          inputTokens,
          outputTokens,
          totalTokens,
          estimatedCost: null,
        },
      },
    );

    if (publicationError) {
      const message = publicationError.message ?? "";
      if (message.includes("no longer active") || publicationError.detail === "job_inactive") {
        return;
      }
      throw new WorkerFailure("publication_failed", false);
    }
    if (!publicationData || typeof publicationData !== "object") {
      throw new WorkerFailure("publication_failed", false);
    }

    const cacheKey = buildCacheKey(job, request);
    const { error: cacheError } = await accountRpc(supabase, "store_generation_cache", {
      p_workspace_id: job.workspaceId,
      p_cache_key: cacheKey,
      p_operation: job.operation,
      p_artifact_entity_type: job.targetEntityType,
      p_artifact_entity_id: job.targetEntityId,
    });
    if (cacheError) {
      console.error(`[worker] cache update failed for job ${job.id}: ${cacheError.code ?? "rpc_error"}`);
    }

    console.log(`[worker] job ${job.id} succeeded`);
  } catch (error) {
    const failure = classifyFailure(error);
    if (failure.code === "cancelled") return;
    await finalizeFailure(supabase, job, failure.code, failure.retryable);
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }
}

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
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(
    `[worker] started id=${WORKER_ID} poll=${POLL_INTERVAL_MS}ms lease=${LEASE_MINUTES}m`,
  );

  while (running) {
    let job = null;
    try {
      job = await claimJob(supabase);
    } catch {
      console.error("[worker] claim loop error");
    }
    if (job) {
      await processJob(supabase, job);
    } else {
      await sleep(POLL_INTERVAL_MS);
    }
  }

  console.log("[worker] stopped");
}

main().catch(() => {
  console.error("[worker] fatal error");
  process.exit(1);
});
