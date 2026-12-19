/**
 * PostgreSQL shared-contract parity harness (BE-04-R1).
 *
 * Runs the storage-independent shared suites (`runRepositoryContractTests` and
 * `runKnowledgeManagementContractTests`) against the real PostgreSQL adapters
 * using real Supabase Auth sessions and the disposable local stack.
 *
 * Gated: ordinary `npm test` skips this file. To run it locally (it mutates the
 * seeded workspaces and therefore needs a fresh seed):
 *
 *   npx supabase@3.6.0 db reset
 *   $env:SYMPOSIUM_DB_CONTRACTS = "1"
 *   npx vitest run src/tests/integration/postgres-contracts.test.ts
 *
 * Environment: local Supabase URL + publishable key from
 * `npx supabase@3.6.0 status -o env` (`SYMPOSIUM_SUPABASE_URL` /
 * `SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY`, or the NEXT_PUBLIC_* equivalents).
 *
 * Privileged fixtures (private revisions, reveals, sources, layout positions and
 * the extra cohort users) are prepared through `docker exec psql`, never through
 * a privileged HTTP path; the adapters under test always use the ordinary
 * user-scoped client.
 */
import { execFileSync } from "node:child_process";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { EntityRef } from "@/domain/contracts";
import { richDocFromPlainText } from "@/domain/content";
import { PostgresGraphRepository } from "@/server/graph/postgres-graph-repository";
import { PostgresLearningRepository } from "@/server/research/postgres-learning-repository";
import { PostgresResearchRepository } from "@/server/research/postgres-research-repository";
import {
  runKnowledgeManagementContractTests,
  type HistoryInspection,
  type KnowledgeManagementContractEnvironment,
  type ManagementContractSession,
  type ObservationHistoryFixture,
  type RelationshipHistoryFixture,
} from "@/tests/contracts/knowledge-management-contract";
import {
  runRepositoryContractTests,
  type ContractSession,
  type RepositoryContractEnvironment,
} from "@/tests/contracts/repository-contract";

const enabled = process.env.SYMPOSIUM_DB_CONTRACTS === "1";

const WORKSPACE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOCKED_OBSERVATION = "10000000-0000-4000-8000-000000000001";
const STAGE2_CANARY = "STAGE2_CANARY_DO_NOT_LEAK";
const SEED_PASSWORD = "symposium-local-seed-only";
const DB_CONTAINER = process.env.SYMPOSIUM_DB_CONTAINER ?? "supabase_db_symposium";

function psql(sql: string): string {
  return execFileSync(
    "docker",
    ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-q", "-At", "-v", "ON_ERROR_STOP=1"],
    { input: sql, encoding: "utf8" },
  ).trim();
}

function psqlJson<T>(sql: string): T {
  return JSON.parse(psql(sql)) as T;
}

const lit = (value: string) => `'${value.replace(/'/g, "''")}'`;
const jsonLit = (value: unknown) => `${lit(JSON.stringify(value))}::jsonb`;

interface ParitySession extends ContractSession {
  readonly email: string;
  readonly client: SupabaseClient;
}

async function signIn(url: string, key: string, email: string, userId: string, workspaceId: string): Promise<ParitySession> {
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: SEED_PASSWORD });
  if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
  return { email, userId, workspaceId, client };
}

/** Creates the two cohort accounts the shared suites need (idempotent). */
function prepareCohortUsers(): void {
  const createUser = (id: string, email: string, username: string) => `
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token,
      reauthentication_token, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data
    )
    values (
      ${lit(id)}, '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated', ${lit(email)},
      extensions.crypt(${lit(SEED_PASSWORD)}, extensions.gen_salt('bf')),
      '2026-12-12T09:00:00Z', '', '', '', '', '', '', '', '',
      '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z',
      '{"provider": "email", "providers": ["email"]}'::jsonb,
      ${jsonLit({ username })}
    )
    on conflict (id) do nothing;`;

  psql(`
    ${createUser("33333333-3333-4333-8333-333333333333", "parity.member@symposium.local", "paritymember")}
    insert into private.workspace_members (workspace_id, user_id, role)
    values (${lit(WORKSPACE_A)}, '33333333-3333-4333-8333-333333333333', 'member')
    on conflict do nothing;

    ${createUser("44444444-4444-4444-8444-444444444444", "parity.secondary@symposium.local", "paritysecondary")}
    select private.provision_account(
      '44444444-4444-4444-8444-444444444444',
      'paritysecondary',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'Parity secondary workspace'
    );
  `);
}

function richBlocks(text: string) {
  return { schemaVersion: 1, blocks: [{ type: "paragraph", inlines: [{ type: "text", text }] }] };
}

function stage1Document(sourceIds: string[]) {
  return {
    schemaVersion: 1,
    originators: [],
    historicalPeriod: "Parity fixture",
    originalContext: richBlocks("Parity context"),
    significance: richBlocks("Parity significance"),
    bottleneck: richBlocks("Parity bottleneck"),
    problemStatement: richBlocks("Parity problem"),
    investigationQuestions: [richBlocks("Which parity holds?")],
    sourceIds,
  };
}

function stage2Document(canary: string, sourceIds: string[]) {
  return {
    schemaVersion: 1,
    coreSolution: richBlocks(`Stage 2 parity solution ${canary}`),
    mechanism: { schemaVersion: 1, blocks: [{ type: "math_block", latex: "E = h f" }] },
    timeline: [],
    originalBreakthrough: null,
    intermediateWorkarounds: [],
    modernDevelopments: [],
    limitations: [],
    crossDimensionalFraming: [],
    claims: [],
    sourceIds,
  };
}

async function runParity(): Promise<void> {
  const url = (
    process.env.SYMPOSIUM_SUPABASE_URL ??
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    ""
  ).replace(/\/$/, "");
  const key =
    process.env.SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    "";
  if (!url || !key) {
    throw new Error(
      "Set SYMPOSIUM_SUPABASE_URL and SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY (npx supabase@3.6.0 status -o env).",
    );
  }

  prepareCohortUsers();

  // The shared suites mutate the seeded workspaces; require a fresh seed so the
  // fixture assumptions (empty secondary workspace, one seeded reveal) hold.
  const secondaryNodes = Number(
    psql(
      `select count(*) from public.observations where workspace_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';`,
    ),
  );
  const seededReveals = Number(
    psql(`select count(*) from private.observation_reveals where workspace_id = ${lit(WORKSPACE_A)};`),
  );
  if (secondaryNodes !== 0 || seededReveals !== 1) {
    throw new Error(
      "The PostgreSQL contract parity suite needs a fresh seed (empty secondary workspace, single seeded reveal). Run `npx --yes supabase@3.6.0 db reset` first.",
    );
  }

  const primary = await signIn(
    url,
    key,
    "avery@symposium.local",
    "11111111-1111-4111-8111-111111111111",
    WORKSPACE_A,
  );
  const sameWorkspaceUser = await signIn(
    url,
    key,
    "parity.member@symposium.local",
    "33333333-3333-4333-8333-333333333333",
    WORKSPACE_A,
  );
  const secondary = await signIn(
    url,
    key,
    "parity.secondary@symposium.local",
    "44444444-4444-4444-8444-444444444444",
    "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  );

  const graphOf = (session: ContractSession) =>
    new PostgresGraphRepository({ supabase: clientOf(session), workspaceId: session.workspaceId });
  const researchOf = (session: ContractSession) =>
    new PostgresResearchRepository({ supabase: clientOf(session), workspaceId: session.workspaceId });
  const learningOf = (session: ContractSession) =>
    new PostgresLearningRepository({ supabase: clientOf(session), workspaceId: session.workspaceId });

  const sessions = new Map<string, ParitySession>([
    [primary.userId, primary],
    [sameWorkspaceUser.userId, sameWorkspaceUser],
    [secondary.userId, secondary],
  ]);
  function clientOf(session: ContractSession): SupabaseClient {
    const found = sessions.get(session.userId);
    if (!found) throw new Error(`unknown parity session ${session.userId}`);
    return found.client;
  }

  // Snapshot counts at suite start (the shared suite creates entities as it runs).
  const baseline = await new PostgresGraphRepository({
    supabase: primary.client,
    workspaceId: primary.workspaceId,
  }).getGraph();

  const repositoryEnvironment: RepositoryContractEnvironment = {
    name: "PostgreSQL adapters",
    fixture: {
      primary: { workspaceId: primary.workspaceId, userId: primary.userId },
      secondary: { workspaceId: secondary.workspaceId, userId: secondary.userId },
      sameWorkspaceUser: {
        workspaceId: sameWorkspaceUser.workspaceId,
        userId: sameWorkspaceUser.userId,
      },
      expectedNodes: baseline.counts.nodes,
      expectedRelationships: baseline.counts.relationships,
      lockedRef: { type: "observation", id: LOCKED_OBSERVATION },
      canary: STAGE2_CANARY,
    },
    graph: graphOf,
    learning: learningOf,
    research: researchOf,
  };

  runRepositoryContractTests(repositoryEnvironment);

  const managementPrimary: ManagementContractSession = {
    workspaceId: primary.workspaceId,
    userId: primary.userId,
  };
  const managementSecondary: ManagementContractSession = {
    workspaceId: secondary.workspaceId,
    userId: secondary.userId,
  };
  const managementSameWorkspace: ManagementContractSession = {
    workspaceId: sameWorkspaceUser.workspaceId,
    userId: sameWorkspaceUser.userId,
  };
  const managementCanary = `BE04_PARITY_CANARY_${crypto.randomUUID()}`;

  async function seedResearchedRelationship(
    session: ManagementContractSession,
  ): Promise<RelationshipHistoryFixture> {
    const graph = graphOf(session);
    const first = await graph.createObservation(
      { kind: "observation", title: `Parity member one ${crypto.randomUUID()}` },
      { idempotencyKey: crypto.randomUUID() },
    );
    const second = await graph.createObservation(
      { kind: "observation", title: `Parity member two ${crypto.randomUUID()}` },
      { idempotencyKey: crypto.randomUUID() },
    );
    const connection = await graph.createConnection(
      {
        kind: "connection",
        title: `Parity researched relationship ${crypto.randomUUID()}`,
        memberIds: [first.id, second.id],
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    const canary = `BE04_REL_CANARY_${crypto.randomUUID()}`;
    const historicalRevisionId = crypto.randomUUID();
    const activeRevisionId = crypto.randomUUID();
    const sourceId = crypto.randomUUID();
    const sourceLinkId = crypto.randomUUID();
    const memberIds = [first.id, second.id];
    const snapshot = jsonLit({ memberIds });
    const ws = lit(session.workspaceId);

    psql(`
      insert into private.connection_revisions (
        id, workspace_id, connection_id, revision_no, stage1, stage2,
        member_snapshot, provenance, schema_version, created_by
      )
      values
        (${lit(historicalRevisionId)}, ${ws}, ${lit(connection.id)}, 1,
          ${jsonLit(stage1Document([sourceId]))},
          ${jsonLit(stage2Document(canary, [sourceId]))},
          ${snapshot}, '{}'::jsonb, 1, ${lit(session.userId)}),
        (${lit(activeRevisionId)}, ${ws}, ${lit(connection.id)}, 2,
          ${jsonLit(stage1Document([sourceId]))},
          ${jsonLit(stage2Document(canary, [sourceId]))},
          ${snapshot}, '{}'::jsonb, 1, ${lit(session.userId)});

      insert into private.sources (id, workspace_id, created_by, title, authors, source_type, metadata)
      values (${lit(sourceId)}, ${ws}, ${lit(session.userId)}, 'Parity source',
              array['Parity Author'], 'manual', '{}'::jsonb);

      insert into private.connection_sources (
        id, workspace_id, connection_id, revision_id, source_id, citation_key, visibility
      )
      values (${lit(sourceLinkId)}, ${ws}, ${lit(connection.id)}, ${lit(activeRevisionId)},
              ${lit(sourceId)}, '[P1]', 'pre_reveal');

      insert into private.connection_reveals (workspace_id, user_id, connection_id, revision_id)
      values (${ws}, ${lit(session.userId)}, ${lit(connection.id)}, ${lit(historicalRevisionId)});

      update public.connections
         set active_revision_id = ${lit(activeRevisionId)}, status = 'ready'
       where workspace_id = ${ws} and id = ${lit(connection.id)};
    `);

    const entry = await researchOf(session).createEntry(
      {
        entityRef: { type: "connection", id: connection.id },
        type: "investigation",
        content: richDocFromPlainText(`Parity research entry ${canary}`),
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    return {
      entityRef: { type: "connection", id: connection.id },
      activeRevisionId,
      historicalRevisionId,
      allRevisionIds: [historicalRevisionId, activeRevisionId],
      researchEntryIds: [entry.id],
      sourceLinkIds: [sourceLinkId],
      revealRevisionIds: [historicalRevisionId],
      canary,
      memberIds,
    };
  }

  async function seedResearchedObservation(
    session: ManagementContractSession,
  ): Promise<ObservationHistoryFixture> {
    const graph = graphOf(session);
    const observation = await graph.createObservation(
      { kind: "observation", title: `Parity researched observation ${crypto.randomUUID()}` },
      { idempotencyKey: crypto.randomUUID() },
    );
    // Make sure the user has a canvas layout, then pin the observation position.
    await graph.getLayout("canvas");

    const canary = `BE04_OBS_CANARY_${crypto.randomUUID()}`;
    const historicalRevisionId = crypto.randomUUID();
    const activeRevisionId = crypto.randomUUID();
    const sourceId = crypto.randomUUID();
    const sourceLinkId = crypto.randomUUID();
    const ws = lit(session.workspaceId);

    psql(`
      insert into private.observation_revisions (
        id, workspace_id, observation_id, revision_no, stage1, stage2,
        provenance, schema_version, created_by
      )
      values
        (${lit(historicalRevisionId)}, ${ws}, ${lit(observation.id)}, 1,
          ${jsonLit(stage1Document([sourceId]))},
          ${jsonLit(stage2Document(canary, [sourceId]))},
          '{}'::jsonb, 1, ${lit(session.userId)}),
        (${lit(activeRevisionId)}, ${ws}, ${lit(observation.id)}, 2,
          ${jsonLit(stage1Document([sourceId]))},
          ${jsonLit(stage2Document(canary, [sourceId]))},
          '{}'::jsonb, 1, ${lit(session.userId)});

      insert into private.sources (id, workspace_id, created_by, title, authors, source_type, metadata)
      values (${lit(sourceId)}, ${ws}, ${lit(session.userId)}, 'Parity source',
              array['Parity Author'], 'manual', '{}'::jsonb);

      insert into private.observation_sources (
        id, workspace_id, observation_id, revision_id, source_id, citation_key, visibility
      )
      values (${lit(sourceLinkId)}, ${ws}, ${lit(observation.id)}, ${lit(activeRevisionId)},
              ${lit(sourceId)}, '[P1]', 'pre_reveal');

      insert into private.observation_reveals (workspace_id, user_id, observation_id, revision_id)
      values (${ws}, ${lit(session.userId)}, ${lit(observation.id)}, ${lit(historicalRevisionId)});

      update public.observations
         set active_revision_id = ${lit(activeRevisionId)}, status = 'ready'
       where workspace_id = ${ws} and id = ${lit(observation.id)};

      insert into public.graph_layout_positions (workspace_id, layout_id, observation_id, x, y)
      select l.workspace_id, l.id, ${lit(observation.id)}, 10, 20
        from public.graph_layouts l
       where l.workspace_id = ${ws}
         and l.user_id = ${lit(session.userId)}
         and l.view_key = 'canvas'
      on conflict do nothing;
    `);

    const entry = await researchOf(session).createEntry(
      {
        entityRef: { type: "observation", id: observation.id },
        type: "investigation",
        content: richDocFromPlainText(`Parity research entry ${canary}`),
      },
      { idempotencyKey: crypto.randomUUID() },
    );

    return {
      entityRef: { type: "observation", id: observation.id },
      activeRevisionId,
      historicalRevisionId,
      allRevisionIds: [historicalRevisionId, activeRevisionId],
      researchEntryIds: [entry.id],
      sourceLinkIds: [sourceLinkId],
      revealRevisionIds: [historicalRevisionId],
      canary,
    };
  }

  async function inspectHistory(
    session: ManagementContractSession,
    entityRef: EntityRef,
  ): Promise<HistoryInspection> {
    const ws = lit(session.workspaceId);
    const id = lit(entityRef.id);

    if (entityRef.type === "connection") {
      return psqlJson<HistoryInspection>(`
        select jsonb_build_object(
          'revisionIds', coalesce((select jsonb_agg(id order by revision_no) from private.connection_revisions
            where workspace_id = ${ws} and connection_id = ${id}), '[]'::jsonb),
          'memberSnapshots', coalesce((select jsonb_agg(member_snapshot->'memberIds' order by revision_no) from private.connection_revisions
            where workspace_id = ${ws} and connection_id = ${id}), '[]'::jsonb),
          'stage1RevisionIds', coalesce((select jsonb_agg(id order by revision_no) from private.connection_revisions
            where workspace_id = ${ws} and connection_id = ${id} and stage1 is not null), '[]'::jsonb),
          'stage2RevisionIds', coalesce((select jsonb_agg(id order by revision_no) from private.connection_revisions
            where workspace_id = ${ws} and connection_id = ${id} and stage2 is not null), '[]'::jsonb),
          'researchEntryIds', coalesce((select jsonb_agg(id) from public.research_entries
            where workspace_id = ${ws} and connection_id = ${id}), '[]'::jsonb),
          'revealKeys', coalesce((select jsonb_agg(workspace_id::text || ':' || user_id::text || ':' || revision_id::text)
            from private.connection_reveals where workspace_id = ${ws} and connection_id = ${id}), '[]'::jsonb),
          'sourceLinkIds', coalesce((select jsonb_agg(id) from private.connection_sources
            where workspace_id = ${ws} and connection_id = ${id}), '[]'::jsonb),
          'sourceLinkVisibilities', coalesce((select jsonb_object_agg(id::text, visibility) from private.connection_sources
            where workspace_id = ${ws} and connection_id = ${id}), '{}'::jsonb),
          'layoutPositionCount', (select count(*) from public.graph_layout_positions p
            where p.workspace_id = ${ws}
              and p.observation_id in (select m.observation_id from public.connection_members m
                where m.workspace_id = ${ws} and m.connection_id = ${id}))
        );
      `);
    }

    return psqlJson<HistoryInspection>(`
      select jsonb_build_object(
        'revisionIds', coalesce((select jsonb_agg(id order by revision_no) from private.observation_revisions
          where workspace_id = ${ws} and observation_id = ${id}), '[]'::jsonb),
        'memberSnapshots', '[]'::jsonb,
        'stage1RevisionIds', coalesce((select jsonb_agg(id order by revision_no) from private.observation_revisions
          where workspace_id = ${ws} and observation_id = ${id} and stage1 is not null), '[]'::jsonb),
        'stage2RevisionIds', coalesce((select jsonb_agg(id order by revision_no) from private.observation_revisions
          where workspace_id = ${ws} and observation_id = ${id} and stage2 is not null), '[]'::jsonb),
        'researchEntryIds', coalesce((select jsonb_agg(id) from public.research_entries
          where workspace_id = ${ws} and observation_id = ${id}), '[]'::jsonb),
        'revealKeys', coalesce((select jsonb_agg(workspace_id::text || ':' || user_id::text || ':' || revision_id::text)
          from private.observation_reveals where workspace_id = ${ws} and observation_id = ${id}), '[]'::jsonb),
        'sourceLinkIds', coalesce((select jsonb_agg(id) from private.observation_sources
          where workspace_id = ${ws} and observation_id = ${id}), '[]'::jsonb),
        'sourceLinkVisibilities', coalesce((select jsonb_object_agg(id::text, visibility) from private.observation_sources
          where workspace_id = ${ws} and observation_id = ${id}), '{}'::jsonb),
        'layoutPositionCount', (select count(*) from public.graph_layout_positions p
          where p.workspace_id = ${ws} and p.observation_id = ${id})
      );
    `);
  }

  const managementEnvironment: KnowledgeManagementContractEnvironment = {
    name: "PostgreSQL adapters",
    fixture: {
      primary: managementPrimary,
      secondary: managementSecondary,
      sameWorkspaceUser: managementSameWorkspace,
      canary: managementCanary,
    },
    graph: graphOf,
    research: researchOf,
    learning: learningOf,
    seedResearchedRelationship,
    seedResearchedObservation,
    inspectHistory,
  };

  runKnowledgeManagementContractTests(managementEnvironment);

  // BE-04 integration: FE-04 creation-recovery and list-status contracts
  // (`resolveCreateEntry`, `listEntriesWithStatus`) against PostgreSQL.
  const recoveryRepository = researchOf(primary);
  describe("BE-04 research recovery contracts: PostgreSQL adapters", () => {
    const entityRef: EntityRef = { type: "observation", id: LOCKED_OBSERVATION };
    const key = `be04-parity-resolve-${crypto.randomUUID()}`;

    it("resolves an unused creation key as unused", async () => {
      expect(await recoveryRepository.resolveCreateEntry(key)).toEqual({ status: "unused" });
    });

    it("resolves a committed creation key and lists entries with status", async () => {
      const created = await recoveryRepository.createEntry(
        {
          entityRef,
          type: "investigation",
          content: richDocFromPlainText("BE-04 recovery parity entry"),
        },
        { idempotencyKey: key },
      );
      const resolution = await recoveryRepository.resolveCreateEntry(key);
      expect(resolution).toEqual({ status: "created", entry: created });
      const list = await recoveryRepository.listEntriesWithStatus(entityRef);
      expect(list.unavailable).toEqual([]);
      expect(list.entries.some((item) => item.id === created.id)).toBe(true);
    });

    it("never resolves another actor's creation key", async () => {
      expect(await researchOf(sameWorkspaceUser).resolveCreateEntry(key)).toEqual({
        status: "unused",
      });
    });
  });
}

if (!enabled) {
  describe.skip("PostgreSQL shared-contract parity (gated by SYMPOSIUM_DB_CONTRACTS=1)", () => {
    it("runs the shared repository and knowledge-management suites against PostgreSQL", () => {
      // Skipped unless a local Supabase stack is running and the gate env is set.
    });
  });
} else {
  await runParity();
}


