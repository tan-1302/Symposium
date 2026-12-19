#!/usr/bin/env node
/**
 * BE-04(-R2) performance probe — representative fixtures + EXPLAIN (ANALYZE).
 *
 * Runs inside ONE transaction against the disposable local database and rolls
 * back, so it leaves no rows behind. Measurements come from the local Docker
 * container (single machine, warm cache) and are indicative only — not
 * production-scale results.
 *
 * Usage: node scripts/db/perf-probe.mjs
 * Requires the local stack: npx supabase@3.6.0 start
 */
import { runSql } from "./psql.mjs";

const WORKSPACE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER = "11111111-1111-4111-8111-111111111111";
const TARGET_OBSERVATION = "10000000-0000-4000-8000-000000000001";
const TARGET_REVISION = "50000000-0000-4000-8000-000000000001";

function asOwner() {
  return `set local role authenticated;\nset local request.jwt.claims = '{"sub": "${OWNER}", "role": "authenticated"}';`;
}

function marker(label) {
  return `select '## ${label}' as marker;`;
}

function executionMs(section) {
  const match = section.match(/Execution Time: ([0-9.]+) ms/);
  return match ? Number(match[1]) : null;
}

function planHighlights(section) {
  return section
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /(Seq Scan|Index Scan|Bitmap|Aggregate|CTE Scan|Function Scan|Sort|Buffers:)/.test(line))
    .slice(0, 5)
    .join(" | ");
}

function insertObservations(from, to) {
  return `
insert into public.observations (id, workspace_id, created_by, kind, origin, title, safe_summary, tags, status, version)
select pg_catalog.gen_random_uuid(), '${WORKSPACE}', '${OWNER}', 'standard', 'manual',
       'Perf observation ' || g, 'perf summary ' || g, array['perf'], 'ready', 1
  from generate_series(${from}, ${to}) g;`;
}

async function main() {
  const reachable = await runSql("select 1;");
  if (reachable.code !== 0) {
    console.error("Cannot reach the local database. Start it with: npx supabase@3.6.0 start");
    process.exit(2);
  }

  const script = [
    "begin;",
    `${asOwner()}`,
  ];

  // 1. knowledge search + graph snapshot at 100 / 500 / 1000 observations ----
  const ranges = [
    [1, 100],
    [101, 500],
    [501, 1000],
  ];
  for (const [from, to] of ranges) {
    script.push("reset role;");
    script.push(insertObservations(from, to));
    script.push(asOwner());
    script.push(marker(`SIZE-${to}`));
    script.push(`explain (analyze, costs off) select api.search_knowledge('${WORKSPACE}', 'Perf observation 42');`);
    script.push(`explain (analyze, costs off) select api.get_graph_snapshot('${WORKSPACE}', 'canvas');`);
  }

  // 2. research / learning / sources fixture ---------------------------------
  script.push("reset role;");
  script.push(`
insert into private.observation_revisions (
  id, workspace_id, observation_id, revision_no, stage1, stage2, provenance, schema_version, created_by
)
select pg_catalog.gen_random_uuid(), '${WORKSPACE}', '${TARGET_OBSERVATION}', g,
       '{"schemaVersion":1,"originators":[],"historicalPeriod":null,"originalContext":{"schemaVersion":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"perf"}]}]},"significance":{"schemaVersion":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"perf"}]}]},"bottleneck":{"schemaVersion":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"perf"}]}]},"problemStatement":{"schemaVersion":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"perf"}]}]},"investigationQuestions":[],"sourceIds":[]}'::jsonb,
       null, '{}'::jsonb, 1, '${OWNER}'
  from generate_series(101, 110) g
  on conflict do nothing;

update public.observations set active_revision_id = (
  select id from private.observation_revisions
   where observation_id = '${TARGET_OBSERVATION}' and revision_no = 110
), status = 'ready'
where id = '${TARGET_OBSERVATION}';

insert into public.research_entries (id, workspace_id, created_by, observation_id, type, title, content, version)
select pg_catalog.gen_random_uuid(), '${WORKSPACE}', '${OWNER}', '${TARGET_OBSERVATION}', 'hypothesis',
       'Perf entry ' || g, '{"schemaVersion":1,"doc":{"type":"doc","content":[]}}'::jsonb, 1
  from generate_series(1, 50) g;

insert into private.sources (id, workspace_id, created_by, title, authors, source_type, metadata)
select pg_catalog.gen_random_uuid(), '${WORKSPACE}', '${OWNER}', 'Perf source ' || g, array['Author'], 'manual', '{}'::jsonb
  from generate_series(1, 250) g;

insert into private.observation_sources (id, workspace_id, observation_id, revision_id, source_id, citation_key, visibility)
select pg_catalog.gen_random_uuid(), '${WORKSPACE}', '${TARGET_OBSERVATION}', '${TARGET_REVISION}',
       s.id, '[P' || row_number() over () || ']', 'pre_reveal'
  from private.sources s
 where s.workspace_id = '${WORKSPACE}' and s.title like 'Perf source %'
 limit 30;

insert into private.observation_sources (id, workspace_id, observation_id, revision_id, source_id, citation_key, visibility)
select pg_catalog.gen_random_uuid(), '${WORKSPACE}', '${TARGET_OBSERVATION}', '${TARGET_REVISION}',
       s.id, '[H' || row_number() over () || ']', 'post_reveal'
  from private.sources s
 where s.workspace_id = '${WORKSPACE}' and s.title like 'Perf source %'
 limit 50 offset 30;
`);

  // Fresh statistics for the fixtures keep the planned plans representative
  // (without ANALYZE the planner works from the tiny seeded row counts).
  script.push("reset role;");
  script.push(
    "analyze private.sources; analyze private.observation_sources; analyze private.connection_sources;" +
      " analyze public.research_entries; analyze private.observation_revisions; analyze public.observations;",
  );

  script.push(asOwner());

  const statements = [
    ["get_learning (active revision)", `select api.get_learning('${WORKSPACE}', 'observation', '${TARGET_OBSERVATION}')`],
    ["get_learning_revision (historical)", `select api.get_learning_revision('${WORKSPACE}', 'observation', '${TARGET_OBSERVATION}', '${TARGET_REVISION}')`],
    ["list_research_revisions", `select api.list_research_revisions('${WORKSPACE}', 'observation', '${TARGET_OBSERVATION}')`],
    ["list_research_entries", `select api.list_research_entries('${WORKSPACE}', 'observation', '${TARGET_OBSERVATION}')`],
    ["list_sources (reveal-aware)", `select api.list_sources('${WORKSPACE}')`],
  ];
  for (const [label, statement] of statements) {
    script.push(marker(label));
    script.push(`explain (analyze, costs off) ${statement};`);
  }

  // 3. Inner query plans with buffers ----------------------------------------
  const innerStatements = [
    [
      "inner: learning source lookup",
      `select coalesce(jsonb_agg(jsonb_build_object('id', s.id) order by os.created_at, os.id), '[]'::jsonb)
         from private.observation_sources os
         join private.sources s on s.workspace_id = os.workspace_id and s.id = os.source_id
        where os.workspace_id = '${WORKSPACE}' and os.observation_id = '${TARGET_OBSERVATION}'`,
    ],
    [
      "inner: visible_sources filter",
      `select count(*) from private.visible_sources s where s.workspace_id = '${WORKSPACE}'`,
    ],
    [
      "inner: research entries for one entity",
      `select coalesce(jsonb_agg(jsonb_build_object('id', r.id) order by r.updated_at desc, r.id), '[]'::jsonb)
         from public.research_entries r
        where r.workspace_id = '${WORKSPACE}' and r.observation_id = '${TARGET_OBSERVATION}'`,
    ],
  ];
  script.push("reset role;");
  for (const [label, statement] of innerStatements) {
    script.push(marker(label));
    script.push(`explain (analyze, buffers, costs off) ${statement};`);
  }
  script.push("rollback;");

  const result = await runSql(script.join("\n"));
  if (result.code !== 0) {
    console.error(result.stderr);
    process.exit(1);
  }

  console.log("BE-04 performance probe (local Docker PostgreSQL 17, single run, warm cache)\n");
  console.log("== knowledge search and graph snapshot ==");
  const sections = result.stdout
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [firstLine, ...rest] = section.split("\n");
      return { label: firstLine.trim(), body: rest.join("\n") };
    });
  let index = 0;
  while (index < sections.length) {
    const current = sections[index];
    if (current.label.startsWith("SIZE-")) {
      const size = Number(current.label.replace("SIZE-", ""));
      const times = [...current.body.matchAll(/Execution Time: ([0-9.]+) ms/g)].map((match) => Number(match[1]));
      const snapshot = times[1];
      console.log(
        `  size=${String(size).padStart(4)}  search_knowledge=${times[0]?.toFixed(2)} ms  get_graph_snapshot=${snapshot?.toFixed(2)} ms`,
      );
      index += 1;
      continue;
    }

    console.log(`  ${current.label.padEnd(38)} ${executionMs(current.body)?.toFixed(2)} ms`);
    const plan = planHighlights(current.body);
    if (plan) console.log(`      ${plan}`);
    index += 1;
  }
}


main().catch((error) => {
  console.error(error);
  process.exit(1);
});
