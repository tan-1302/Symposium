#!/usr/bin/env node
/**
 * BE-01 concurrency probe — real independent PostgreSQL sessions.
 *
 * pgTAP runs each suite inside one transaction, so a true race between two
 * writers cannot be expressed there. `dblink` is not usable in this local stack:
 * the `postgres` role is not a superuser and 127.0.0.1 is `trust`, so dblink
 * refuses a credential-free loopback connection. This script therefore opens two
 * separate `psql` sessions against the disposable local database.
 *
 * Scenarios
 *   1. Two sessions create the same observation with one idempotency key:
 *      exactly one entity, both callers receive the identical identifier.
 *   2. Two sessions claim the same member ordinal on one Connection:
 *      exactly one commits, the other is a unique violation, ordinals stay dense.
 *   3. Two sessions patch the same layout version: exactly one commits,
 *      the other is a stale-version conflict.
 *   4. Two sessions update and delete the same research entry at one version:
 *      exactly one succeeds, no newer edit is discarded silently.
 *   5. Two sessions provision the same account at once: exactly one private
 *      workspace, one owner membership, one profile, identical workspace id.
 *
 * Usage: node scripts/db/concurrency-probe.mjs
 * Requires the local stack: npx supabase@3.6.0 start
 */
import {
  DB_CONTAINER,
  asUser,
  queryJson,
  queryValue,
  runConcurrently,
  runSql,
} from "./psql.mjs";

const WORKSPACE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER = "11111111-1111-4111-8111-111111111111";
const LIGHT = "10000000-0000-4000-8000-000000000001";
const MUSIC = "10000000-0000-4000-8000-000000000002";
const WAVE = "10000000-0000-4000-8000-000000000003";
const FOURIER = "10000000-0000-4000-8000-000000000005";
const LIGHT_MUSIC = "20000000-0000-4000-8000-000000000001";

const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
}

function trimmed(text, limit = 160) {
  const single = String(text).replace(/\s+/g, " ").trim();
  return single.length > limit ? `${single.slice(0, limit)}…` : single;
}

async function scenarioIdempotentCreate() {
  const key = "concurrency-key-0001";
  const sql = `
begin;
${asUser(OWNER)}
select api.create_observation(
  '${WORKSPACE}',
  '{"kind": "observation", "title": "CONCURRENCY_CANARY_CREATE"}'::jsonb,
  repeat('1', 64),
  '${key}'
) ->> 'id';
select pg_sleep(0.6);
commit;
`;

  const [first, second] = await runConcurrently([sql, sql]);
  const entityCount = await queryValue(`
    select count(*) from public.observations
     where workspace_id = '${WORKSPACE}'
       and title = 'CONCURRENCY_CANARY_CREATE';`);
  const ledgerCount = await queryValue(`
    select count(*) from private.idempotency_records
     where workspace_id = '${WORKSPACE}'
       and idempotency_key = '${key}';`);

  const ids = [first, second]
    .filter((session) => session.code === 0)
    .map((session) => session.stdout.trim().split("\n")[0]);
  const sameId = ids.length === 2 && ids[0] === ids[1] && ids[0].length === 36;

  record(
    "concurrent same-key create yields one entity and one ledger row",
    sameId && entityCount === "1" && ledgerCount === "1",
    `ids=${ids.join(",") || "none"} entities=${entityCount} ledger=${ledgerCount}`,
  );

  await runSql(`
    delete from public.observations
     where workspace_id = '${WORKSPACE}'
       and title = 'CONCURRENCY_CANARY_CREATE';
    delete from private.idempotency_records
     where workspace_id = '${WORKSPACE}' and idempotency_key = '${key}';
  `);
}

async function scenarioMemberOrdinal() {
  const memberInsert = (observationId) => `
begin;
insert into public.connection_members
  (workspace_id, connection_id, observation_id, ordinal)
values ('${WORKSPACE}', '${LIGHT_MUSIC}', '${observationId}', 2);
select pg_sleep(0.6);
commit;
`;

  const [first, second] = await runConcurrently([
    memberInsert(FOURIER),
    memberInsert(WAVE),
  ]);

  const committed = [first, second].filter((session) => session.code === 0);
  const rejected = [first, second].filter((session) => session.code !== 0);

  const members = await queryValue(`
    select count(*) from public.connection_members
     where workspace_id = '${WORKSPACE}'
       and connection_id = '${LIGHT_MUSIC}';`);
  const ordinals = await queryValue(`
    select string_agg(ordinal::text, ',' order by ordinal)
      from public.connection_members
     where workspace_id = '${WORKSPACE}'
       and connection_id = '${LIGHT_MUSIC}';`);

  record(
    "concurrent writers cannot claim the same member ordinal",
    committed.length === 1 &&
      rejected.length === 1 &&
      members === "3" &&
      ordinals === "0,1,2",
    `committed=${committed.length} rejected=${rejected.length} members=${members} ordinals=${ordinals}`,
  );

  await runSql(`
    delete from public.connection_members
     where workspace_id = '${WORKSPACE}'
       and connection_id = '${LIGHT_MUSIC}'
       and ordinal = 2;
  `);
}

async function scenarioLayoutVersion() {
  const version = await queryValue(`
    select version from public.graph_layouts
     where workspace_id = '${WORKSPACE}'
       and user_id = '${OWNER}'
       and view_key = 'canvas';`);

  const patch = (x) => `
begin;
${asUser(OWNER)}
select api.patch_layout(
  '${WORKSPACE}', 'canvas', ${version},
  '[{"observationId": "${MUSIC}", "x": ${x}, "y": 120}]'::jsonb,
  null
);
select pg_sleep(0.6);
commit;
`;

  const [first, second] = await runConcurrently([patch(1200), patch(1500)]);
  const committed = [first, second].filter((session) => session.code === 0);
  const rejected = [first, second].filter((session) => session.code !== 0);

  const after = await queryJson(`
    select jsonb_build_object(
      'version', version,
      'x', (select x from public.graph_layout_positions
             where workspace_id = '${WORKSPACE}'
               and observation_id = '${MUSIC}'
             limit 1)
    )
      from public.graph_layouts
     where workspace_id = '${WORKSPACE}'
       and user_id = '${OWNER}'
       and view_key = 'canvas';`);

  record(
    "concurrent layout patches serialise on the expected version",
    committed.length === 1 &&
      rejected.length === 1 &&
      Number(after.version) === Number(version) + 1 &&
      [1200, 1500].includes(Number(after.x)),
    `committed=${committed.length} rejected=${rejected.length} version=${after.version} x=${String(after.x)}`,
  );

  await runSql(`
    update public.graph_layout_positions
       set x = 320, y = 0
     where workspace_id = '${WORKSPACE}'
       and observation_id = '${MUSIC}';
  `);
}

async function scenarioResearchEditDelete() {
  const entry = await queryJson(`
    ${asUser(OWNER)}
    select api.create_research_entry(
      '${WORKSPACE}',
      jsonb_build_object(
        'entityRef', jsonb_build_object('type', 'observation', 'id', '${LIGHT}'),
        'type', 'hypothesis',
        'content', jsonb_build_object(
          'schemaVersion', 1,
          'doc', jsonb_build_object(
            'type', 'doc',
            'content', jsonb_build_array(
              jsonb_build_object(
                'type', 'paragraph',
                'content', jsonb_build_array(
                  jsonb_build_object('type', 'text', 'text', 'concurrency race')))))))
      ,
      repeat('a', 64),
      'concurrency-research-key'
    );`);

  const entryId = entry.id;
  const update = `
begin;
${asUser(OWNER)}
select api.update_research_entry(
  '${entryId}',
  1,
  '{"expectedVersion": 1, "content": {"schemaVersion": 1, "doc": {"type": "doc", "content": [
     {"type": "paragraph", "content": [{"type": "text", "text": "edited"}]}]}}}'::jsonb
);
select pg_sleep(0.6);
commit;
`;
  const remove = `
begin;
${asUser(OWNER)}
select api.delete_research_entry('${entryId}', 1, null, null);
select pg_sleep(0.6);
commit;
`;

  const [edit, del] = await runConcurrently([update, remove]);
  const committed = [edit, del].filter((session) => session.code === 0);
  const rejected = [edit, del].filter((session) => session.code !== 0);

  const finalState = await queryJson(`
    select jsonb_build_object(
      'remaining', (select count(*) from public.research_entries where id = '${entryId}'),
      'version', coalesce((select version from public.research_entries where id = '${entryId}'), 0)
    );`);

  // Exactly one writer wins. If the edit won the row is still there at version 2;
  // if the delete won it is gone. A silent discard of the newer edit is a failure.
  const consistent =
    (finalState.remaining === 1 && finalState.version === 2) ||
    (finalState.remaining === 0 && finalState.version === 0);

  record(
    "concurrent research edit and delete cannot both win",
    committed.length === 1 && rejected.length === 1 && consistent,
    `committed=${committed.length} rejected=${rejected.length} remaining=${finalState.remaining} version=${finalState.version}`,
  );

  await runSql(`
    delete from public.research_entries where id = '${entryId}';
    delete from private.idempotency_records
     where operation = 'create:research'
       and idempotency_key = 'concurrency-research-key';
  `);
}

async function scenarioConcurrentProvisioning() {
  const userId = "55555555-5555-4555-8555-555555555555";
  const workspaceA = "77777777-7777-4777-8777-777777777771";
  const workspaceB = "77777777-7777-4777-8777-777777777772";

  await runSql(`
    insert into auth.users (id, aud, role, email)
    values ('${userId}', 'authenticated', 'authenticated', 'provision-race@symposium.local')
    on conflict (id) do nothing;
  `);

  const provision = (workspaceId) => `
begin;
select private.provision_account('${userId}', 'raceuser', '${workspaceId}', 'Race workspace');
select pg_sleep(0.6);
commit;
`;

  const [first, second] = await runConcurrently([
    provision(workspaceA),
    provision(workspaceB),
  ]);
  const workspaceCount = await queryValue(`
    select count(*) from public.workspaces where owner_id = '${userId}';`);
  const memberCount = await queryValue(`
    select count(*) from private.workspace_members
     where user_id = '${userId}' and role = 'owner';`);
  const profileCount = await queryValue(`
    select count(*) from public.profiles where user_id = '${userId}';`);

  const ids = [first, second]
    .filter((session) => session.code === 0)
    .map((session) => session.stdout.trim().split("\n")[0]);
  const sameId = ids.length === 2 && ids[0] === ids[1] && ids[0].length === 36;

  record(
    "concurrent provisioning yields one workspace and one owner membership",
    sameId &&
      workspaceCount === "1" &&
      memberCount === "1" &&
      profileCount === "1",
    `ids=${ids.join(",") || "none"} workspaces=${workspaceCount} members=${memberCount} profiles=${profileCount}`,
  );

  await runSql(`
    delete from public.workspaces where owner_id = '${userId}';
    delete from public.profiles where user_id = '${userId}';
    delete from auth.users where id = '${userId}';
  `);
}

async function main() {
  const reachable = await runSql("select 1;");
  if (reachable.code !== 0) {
    console.error(
      `Cannot reach the local database in container '${DB_CONTAINER}'. Start it with: npx supabase@3.6.0 start`,
    );
    console.error(reachable.stderr.trim());
    process.exit(2);
  }

  await scenarioIdempotentCreate();
  await scenarioMemberOrdinal();
  await scenarioLayoutVersion();
  await scenarioResearchEditDelete();
  await scenarioConcurrentProvisioning();

  const failed = results.filter((result) => !result.ok);
  for (const result of results) {
    console.log(
      `${result.ok ? "PASS" : "FAIL"}  ${result.name}\n      ${trimmed(result.detail)}`,
    );
  }
  console.log(
    `\n${results.length - failed.length}/${results.length} concurrency scenarios passed`,
  );

  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
