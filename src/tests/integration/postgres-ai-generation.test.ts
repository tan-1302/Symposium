/**
 * FE-12B — Live PostgreSQL generation bridge verification (gated).
 *
 * Proves against the real local Supabase/PostgreSQL stack that:
 *  - service-role generation RPCs claim, publish RichBlocks Stage 1 + full
 *    Stage 2, finalize the job and settle quota/usage atomically;
 *  - browser roles cannot call privileged generation wrappers;
 *  - cancellation is lease-fenced and can never publish afterwards;
 *  - Stage 2 content is durably stored but hidden from locked projections and
 *    disclosed only after explicit per-user reveal.
 *
 * Run with:
 *   npx --yes supabase@3.6.0 db reset
 *   $env:SYMPOSIUM_DB_CONTRACTS = "1"
 *   $env:SYMPOSIUM_SUPABASE_URL = "http://127.0.0.1:54321"
 *   $env:SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY = "<local publishable key>"
 *   $env:SYMPOSIUM_SUPABASE_SERVICE_ROLE_KEY = "<local service role key>"
 *   npx vitest run src/tests/integration/postgres-ai-generation.test.ts
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import { PostgresLearningRepository } from "@/server/research/postgres-learning-repository";

const enabled = process.env.SYMPOSIUM_DB_CONTRACTS === "1";
const DB_CONTAINER = process.env.SYMPOSIUM_DB_CONTAINER ?? "supabase_db_symposium";
const SEED_PASSWORD = "symposium-local-seed-only";
const CANARY = `FE12B_STAGE2_CANARY_${randomUUID()}`;

function psql(sql: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-q", "-At", "-v", "ON_ERROR_STOP=1"],
    { input: sql, encoding: "utf8" },
  ).trim();
}

const lit = (value: string) => `'${value.replace(/'/g, "''")}'`;
const jsonLit = (value: unknown) => `${lit(JSON.stringify(value))}::jsonb`;

function richBlocks(text: string) {
  return {
    schemaVersion: 1,
    blocks: [{ type: "paragraph", inlines: [{ type: "text", text }] }],
  };
}

function stage1Document() {
  return {
    schemaVersion: 1,
    originators: [
      {
        name: "Parity Originator",
        context: richBlocks("Originator context"),
        sourceIds: [],
      },
    ],
    historicalPeriod: "Parity period",
    originalContext: richBlocks("Parity context"),
    significance: richBlocks("Parity significance"),
    bottleneck: richBlocks("Parity bottleneck"),
    problemStatement: richBlocks("Parity problem"),
    investigationQuestions: [richBlocks("Which parity holds?")],
    sourceIds: [],
  };
}

function stage2Document() {
  return {
    schemaVersion: 1,
    coreSolution: richBlocks(`Durable Stage 2 solution ${CANARY}`),
    mechanism: richBlocks("Parity mechanism"),
    timeline: [
      { period: "2026", event: richBlocks("Parity event"), sourceIds: [] },
    ],
    originalBreakthrough: richBlocks("Parity breakthrough"),
    intermediateWorkarounds: [richBlocks("Parity workaround")],
    modernDevelopments: [richBlocks("Parity modern development")],
    limitations: [richBlocks("Parity limitation")],
    crossDimensionalFraming: [richBlocks("Parity framing")],
    claims: [
      {
        text: richBlocks("Parity claim"),
        sourceIds: [],
        evidenceType: "interpretation",
        verification: "partial",
      },
    ],
    sourceIds: [],
  };
}

async function createIsolatedActor() {
  const userId = randomUUID();
  const workspaceId = randomUUID();
  const email = `fe12b.${userId.slice(0, 8)}@symposium.local`;
  const username = `fe12b${userId.slice(0, 8)}`;
  const observationId = randomUUID();

  psql(`
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token,
      reauthentication_token, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data
    ) values (
      ${lit(userId)}, '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated', ${lit(email)},
      extensions.crypt(${lit(SEED_PASSWORD)}, extensions.gen_salt('bf')),
      '2026-12-12T09:00:00Z', '', '', '', '', '', '', '', '',
      '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z',
      '{"provider": "email", "providers": ["email"]}'::jsonb,
      ${jsonLit({ username })}
    );
    select private.provision_account(
      ${lit(userId)}, ${lit(username)}, ${lit(workspaceId)}, 'FE-12B generation workspace'
    );
    insert into public.observations (id, workspace_id, created_by, kind, origin, title, status)
    values (
      ${lit(observationId)}, ${lit(workspaceId)}, ${lit(userId)},
      'standard', 'user', 'FE-12B generation observation', 'draft'
    );
  `);

  return { userId, workspaceId, email, observationId };
}

async function createUserClient(
  url: string,
  key: string,
  email: string,
) {
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({
    email,
    password: SEED_PASSWORD,
  });
  if (error) throw new Error(`sign-in failed: ${error.message}`);
  return client;
}

describe.skipIf(!enabled)(
  "FE-12B PostgreSQL generation bridge (gated by SYMPOSIUM_DB_CONTRACTS=1)",
  () => {
    it("publishes Stage 1 + durable Stage 2 atomically with settlement, cancellation fencing and reveal gating", async () => {
      const url = (
        process.env.SYMPOSIUM_SUPABASE_URL ??
        process.env.NEXT_PUBLIC_SUPABASE_URL ??
        ""
      ).replace(/\/$/, "");
      const publishableKey =
        process.env.SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY ??
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
        "";
      const serviceKey =
        process.env.SYMPOSIUM_SUPABASE_SERVICE_ROLE_KEY ??
        process.env.SUPABASE_SERVICE_ROLE_KEY ??
        "";
      if (!url || !publishableKey || !serviceKey) {
        throw new Error(
          "Set SYMPOSIUM_SUPABASE_URL, SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY and SYMPOSIUM_SUPABASE_SERVICE_ROLE_KEY.",
        );
      }

      const actor = await createIsolatedActor();
      const userClient = await createUserClient(url, publishableKey, actor.email);
      const service = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const entityRef: EntityRef = {
        type: "observation",
        id: actor.observationId,
      };

      // 1. Create + reserve + claim a durable job through service-role RPCs.
      const created = await service
        .schema("account_api")
        .rpc("create_generation_job", {
          p_workspace_id: actor.workspaceId,
          p_requested_by: actor.userId,
          p_operation: "observation",
          p_request: { prompt: "Canary observation topic" },
          p_request_hash: "hash-1",
          p_idempotency_key: `fe12b-${randomUUID()}`,
          p_target_entity_type: "observation",
          p_target_entity_id: actor.observationId,
          p_max_attempts: 3,
        });
      expect(created.error).toBeNull();
      const jobId = created.data[0]?.job_id as string;
      expect(jobId).toBeTruthy();

      const reserved = await service.schema("account_api").rpc("reserve_quota", {
        p_user_id: actor.userId,
        p_job_id: jobId,
        p_reserved_units: 10,
        p_expires_in_minutes: 60,
      });
      expect(reserved.error).toBeNull();

      const claimed = await service.schema("account_api").rpc("claim_generation_job", {
        p_workspace_id: actor.workspaceId,
        p_worker_id: randomUUID(),
        p_lease_minutes: 5,
      });
      expect(claimed.error).toBeNull();
      const claimedRow = claimed.data[0] as {
        job_id: string;
        lease_token: string;
      };
      expect(claimedRow.job_id).toBe(jobId);
      expect(claimedRow.lease_token).toBeTruthy();

      // 2. Browser roles cannot call the service-role-only job wrapper.
      const denied = await userClient
        .schema("account_api")
        .rpc("get_generation_job", {
          p_workspace_id: actor.workspaceId,
          p_job_id: jobId,
        });
      expect(denied.error).toBeTruthy();

      // 3. Publish full RichBlocks Stage 2 atomically with completion/settlement.
      const published = await service
        .schema("account_api")
        .rpc("publish_generated_research", {
          p_job_id: jobId,
          p_lease_token: claimedRow.lease_token,
          p_workspace_id: actor.workspaceId,
          p_entity_type: "observation",
          p_entity_id: actor.observationId,
          p_stage1: stage1Document(),
          p_stage2: stage2Document(),
          p_provenance: {
            source: "groq",
            model: "openai/gpt-oss-120b",
            promptVersion: "ai-02-r1.0",
            pipeline: "ai-03-worker",
          },
          p_provider: "groq",
          p_model: "openai/gpt-oss-120b",
          p_prompt_version: "ai-02-r1.0",
          p_schema_version: 1,
          p_created_by: actor.userId,
          p_settled_units: 77,
          p_usage: {
            inputTokens: 40,
            outputTokens: 37,
            totalTokens: 77,
            estimatedCost: null,
          },
        });
      expect(published.error).toBeNull();
      const revisionId = published.data?.revisionId as string;
      expect(revisionId).toBeTruthy();
      expect(published.data?.stage2Published).toBe(true);

      const persisted = JSON.parse(
        psql(`select jsonb_build_object(
          'jobState', (select state from private.generation_jobs where id = ${lit(jobId)}),
          'jobResult', (select result_entity_id from private.generation_jobs where id = ${lit(jobId)}),
          'quotaState', (select state from private.quota_reservations where job_id = ${lit(jobId)}),
          'settledUnits', (select settled_units from private.quota_reservations where job_id = ${lit(jobId)}),
          'usageTotal', (select total_tokens from private.usage_logs where job_id = ${lit(jobId)} limit 1),
          'stage2HasCanary', (select (stage2::text like ${lit(`%${CANARY}%`)}) from private.observation_revisions where id = ${lit(revisionId)})
        )`),
      ) as Record<string, unknown>;
      expect(persisted).toMatchObject({
        jobState: "succeeded",
        jobResult: actor.observationId,
        quotaState: "settled",
        usageTotal: 77,
        stage2HasCanary: true,
      });
      expect(Number(persisted.settledUnits)).toBe(77);

      // 4. Locked projection hides the canary; explicit reveal discloses it.
      const learning = new PostgresLearningRepository({
        supabase: userClient,
        workspaceId: actor.workspaceId,
      });
      const locked = await learning.getLearning(entityRef);
      expect(locked.stage2).toEqual({ state: "locked", revisionId });
      expect(JSON.stringify(locked)).not.toContain(CANARY);

      const revealed = await learning.reveal(entityRef, revisionId);
      expect(revealed.stage2.state).toBe("revealed");
      expect(JSON.stringify(revealed)).toContain(CANARY);

      // 5. Cancellation fences publication even with a stale worker lease.
      const second = await service
        .schema("account_api")
        .rpc("create_generation_job", {
          p_workspace_id: actor.workspaceId,
          p_requested_by: actor.userId,
          p_operation: "refresh",
          p_request: { prompt: "Cancelled refresh" },
          p_request_hash: "hash-2",
          p_idempotency_key: `fe12b-${randomUUID()}`,
          p_target_entity_type: "observation",
          p_target_entity_id: actor.observationId,
          p_max_attempts: 3,
        });
      expect(second.error).toBeNull();
      const secondId = second.data[0]?.job_id as string;
      await service.schema("account_api").rpc("reserve_quota", {
        p_user_id: actor.userId,
        p_job_id: secondId,
        p_reserved_units: 10,
        p_expires_in_minutes: 60,
      });
      const secondClaim = await service
        .schema("account_api")
        .rpc("claim_generation_job", {
          p_workspace_id: actor.workspaceId,
          p_worker_id: randomUUID(),
          p_lease_minutes: 5,
        });
      const secondLease = secondClaim.data[0]?.lease_token as string;
      const cancelled = await service
        .schema("account_api")
        .rpc("cancel_generation_job", {
          p_job_id: secondId,
          p_lease_token: null,
        });
      expect(cancelled.error).toBeNull();
      expect(cancelled.data).toBe(true);

      const blockedPublish = await service
        .schema("account_api")
        .rpc("publish_generated_research", {
          p_job_id: secondId,
          p_lease_token: secondLease,
          p_workspace_id: actor.workspaceId,
          p_entity_type: "observation",
          p_entity_id: actor.observationId,
          p_stage1: stage1Document(),
          p_stage2: stage2Document(),
          p_provenance: { source: "groq" },
          p_provider: "groq",
          p_model: "openai/gpt-oss-120b",
          p_prompt_version: "ai-02-r1.0",
          p_schema_version: 1,
          p_created_by: actor.userId,
          p_settled_units: 10,
          p_usage: null,
        });
      expect(blockedPublish.error).toBeTruthy();
      const afterCancel = JSON.parse(
        psql(`select jsonb_build_object(
          'state', (select state from private.generation_jobs where id = ${lit(secondId)}),
          'quotaState', (select state from private.quota_reservations where job_id = ${lit(secondId)}),
          'revisionCount', (select count(*) from private.observation_revisions where observation_id = ${lit(actor.observationId)})
        )`),
      ) as Record<string, unknown>;
      expect(afterCancel.state).toBe("cancelled");
      expect(afterCancel.quotaState).toBe("released");
      expect(Number(afterCancel.revisionCount)).toBe(1);
    }, 60_000);
  },
);

if (!enabled) {
  describe.skip("FE-12B PostgreSQL generation bridge (gated by SYMPOSIUM_DB_CONTRACTS=1)", () => {
    it("requires the local Supabase/PostgreSQL stack", () => {});
  });
}
