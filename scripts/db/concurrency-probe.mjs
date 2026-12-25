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
 *   6. Session A archives an observation (holding FOR UPDATE) while session B
 *      creates a relationship containing it: the relationship must be rejected
 *      with `archived_member` and no active relationship may reference an
 *      archived observation.
 *   7. Session A creates a relationship (holding FOR SHARE on its members)
 *      while session B archives one member: the archive waits, re-reads the
 *      incident relationships and archives the just-created relationship too.
 *   8. Two sessions update one note at the same expectedVersion: exactly one
 *      commits, the other is a stale-version conflict.
 *   9. Two sessions reorder one checklist at the same expectedVersion: the
 *      parent checklist lock serialises them, exactly one commits.
 *  10. A third session holds the attachment row lock while a service-role
 *      finalization and an owner removal queue: removal always wins the final
 *      state and a removed attachment is never resurrected as ready.
 *  11. Cleanup completion and finalization race on one removed intent: the
 *      finalization is refused, cleanup completes and metadata is deleted.
 *
 * Scenarios 6 and 7 use dedicated canary observations so the seed stays intact.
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
  sleep,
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

/** Dedicated canary observation used by the archival/relationship races. */
async function createCanaryObservation(title, key) {
  return queryValue(`
begin;
${asUser(OWNER)}
select api.create_observation(
  '${WORKSPACE}',
  '{"kind": "observation", "title": "${title}"}'::jsonb,
  repeat('a', 64),
  '${key}'
) ->> 'id';
commit;
`);
}

async function cleanupArchiveCanaries() {
  await runSql(`
    delete from public.connections
     where workspace_id = '${WORKSPACE}'
       and title like 'CONCURRENCY_CANARY_ARCHIVE%';
    delete from public.observations
     where workspace_id = '${WORKSPACE}'
       and title like 'CONCURRENCY_CANARY_ARCHIVE%';
    delete from private.idempotency_records
     where workspace_id = '${WORKSPACE}'
       and idempotency_key like 'concurrency-archive%';
  `);
}

async function activeConnectionsWithArchivedMembers() {
  return queryValue(`
    select count(*)
      from public.connections c
      join public.connection_members m
        on m.workspace_id = c.workspace_id and m.connection_id = c.id
      join public.observations o
        on o.workspace_id = m.workspace_id and o.id = m.observation_id
     where c.workspace_id = '${WORKSPACE}'
       and c.status <> 'archived'
       and o.status = 'archived';`);
}

async function scenarioArchivalBeatsRelationshipCreation() {
  const anchor = await createCanaryObservation(
    "CONCURRENCY_CANARY_ARCHIVE_A",
    "concurrency-archive-a",
  );
  const other = await createCanaryObservation(
    "CONCURRENCY_CANARY_ARCHIVE_B",
    "concurrency-archive-b",
  );
  const connectionTitle = "CONCURRENCY_CANARY_ARCHIVE_CONN";

  const archiveSql = `
begin;
${asUser(OWNER)}
select api.archive_observation('${WORKSPACE}', '${anchor}', 1) ->> 'version';
select pg_sleep(0.8);
commit;
`;
  const createSql = `
begin;
${asUser(OWNER)}
select pg_sleep(0.4);
select api.create_connection(
  '${WORKSPACE}',
  jsonb_build_object(
    'kind', 'connection',
    'title', '${connectionTitle}',
    'memberIds', jsonb_build_array('${anchor}', '${other}')
  ),
  repeat('b', 64),
  'concurrency-archive-conn-1'
) ->> 'id';
commit;
`;

  const [archive, create] = await runConcurrently([archiveSql, createSql]);
  const createdRows = await queryValue(`
    select count(*) from public.connections
     where workspace_id = '${WORKSPACE}' and title = '${connectionTitle}';`);
  const staleActive = await activeConnectionsWithArchivedMembers();

  record(
    "archival holding the observation lock rejects a concurrent relationship",
    archive.code === 0 &&
      create.code !== 0 &&
      create.stderr.includes("archived_member") &&
      createdRows === "0" &&
      staleActive === "0",
    `archive=${archive.code === 0 ? "committed" : trimmed(archive.stderr)} create=${
      create.code !== 0 ? "rejected(archived_member)" : "COMMITTED"
    } rows=${createdRows} activeWithArchivedMember=${staleActive}`,
  );

  await cleanupArchiveCanaries();
}

async function scenarioRelationshipBeatsArchival() {
  const first = await createCanaryObservation(
    "CONCURRENCY_CANARY_ARCHIVE_C",
    "concurrency-archive-c",
  );
  const second = await createCanaryObservation(
    "CONCURRENCY_CANARY_ARCHIVE_D",
    "concurrency-archive-d",
  );
  const connectionTitle = "CONCURRENCY_CANARY_ARCHIVE_ORDER2";

  const createSql = `
begin;
${asUser(OWNER)}
select api.create_connection(
  '${WORKSPACE}',
  jsonb_build_object(
    'kind', 'connection',
    'title', '${connectionTitle}',
    'memberIds', jsonb_build_array('${first}', '${second}')
  ),
  repeat('c', 64),
  'concurrency-archive-conn-2'
) ->> 'id';
select pg_sleep(0.8);
commit;
`;
  const archiveSql = `
begin;
${asUser(OWNER)}
select pg_sleep(0.4);
select api.archive_observation('${WORKSPACE}', '${first}', 1) ->> 'archivedRelationshipIds';
commit;
`;

  const [create, archive] = await runConcurrently([createSql, archiveSql]);
  const connectionId = await queryValue(`
    select id from public.connections
     where workspace_id = '${WORKSPACE}' and title = '${connectionTitle}';`);
  const status = await queryValue(`
    select status from public.connections where id = '${connectionId}';`);
  const memberCount = await queryValue(`
    select count(*) from public.connection_members where connection_id = '${connectionId}';`);
  const archivedIdsLine = archive.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .pop() ?? "";
  const staleActive = await activeConnectionsWithArchivedMembers();

  record(
    "relationship creation holding member locks is archived by the following archive",
    create.code === 0 &&
      archive.code === 0 &&
      status === "archived" &&
      memberCount === "2" &&
      archivedIdsLine.includes(connectionId) &&
      staleActive === "0",
    `create=${create.code === 0 ? "committed" : trimmed(create.stderr)} archive=${
      archive.code === 0 ? "committed" : trimmed(archive.stderr)
    } status=${status} members=${memberCount} archivedIds=${trimmed(archivedIdsLine, 80)}`,
  );

  await cleanupArchiveCanaries();
}

/** Two sessions publishing research for one entity must allocate distinct revisions. */
const BE04_STAGE1_JSON =
  '\'{"schemaVersion":1,"originators":[],"historicalPeriod":null,' +
  '"originalContext":[{"type":"paragraph","text":"concurrency context"}],' +
  '"significance":[{"type":"paragraph","text":"concurrency significance"}],' +
  '"bottleneck":[{"type":"paragraph","text":"concurrency bottleneck"}],' +
  '"problemStatement":[{"type":"paragraph","text":"concurrency problem"}],' +
  '"investigationQuestions":[],"sourceIds":[]}\'::jsonb';

async function scenarioConcurrentPublication() {
  const observationId = await queryValue(`
begin;
${asUser(OWNER)}
select api.create_observation(
  '${WORKSPACE}',
  '{"kind": "observation", "title": "CONCURRENCY_CANARY_PUBLICATION"}'::jsonb,
  repeat('e', 64),
  'concurrency-publication-obs'
) ->> 'id';
commit;
`);

  const publish = `
begin;
select private.publish_research_revision(
  '${WORKSPACE}',
  'observation',
  '${observationId}',
  ${BE04_STAGE1_JSON},
  null,
  '{"fixture": "concurrency"}'::jsonb,
  'synthetic',
  'fixture',
  'v1',
  1,
  null,
  '[]'::jsonb,
  true
) ->> 'revisionNo';
select pg_sleep(0.6);
commit;
`;

  const [first, second] = await runConcurrently([publish, publish]);
  const numbers = [first, second]
    .filter((session) => session.code === 0)
    .map((session) => session.stdout.trim().split("\n").filter(Boolean).pop());
  const revisionCount = await queryValue(`
    select count(*) from private.observation_revisions
     where observation_id = '${observationId}';`);
  const activeCount = await queryValue(`
    select count(*) from public.observations o
     where o.id = '${observationId}'
       and o.active_revision_id is not null
       and exists (
         select 1 from private.observation_revisions r
          where r.id = o.active_revision_id and r.observation_id = o.id
       );`);
  const distinct = new Set(numbers).size === 2;

  record(
    "concurrent publication allocates distinct revision numbers and one active pointer",
    numbers.length === 2 &&
      distinct &&
      revisionCount === "2" &&
      activeCount === "1",
    `revisions=${numbers.join(",") || "none"} rows=${revisionCount} activePointer=${activeCount}`,
  );

  await runSql(`
    delete from private.observation_revisions
     where workspace_id = '${WORKSPACE}' and observation_id = '${observationId}';
    delete from public.observations
     where workspace_id = '${WORKSPACE}' and id = '${observationId}';
    delete from private.idempotency_records
     where workspace_id = '${WORKSPACE}' and idempotency_key = 'concurrency-publication-obs';
  `);
}

const BE04_STAGE2_JSON =
  '\'{"schemaVersion":1,"coreSolution":[{"type":"paragraph","text":"concurrency solution"}],' +
  '"mechanism":[{"type":"paragraph","text":"concurrency mechanism"}],' +
  '"timeline":[],"originalBreakthrough":null,"intermediateWorkarounds":[],' +
  '"modernDevelopments":[],"limitations":[],"crossDimensionalFraming":[],' +
  '"claims":[],"sourceIds":[]}\'::jsonb';

const BE04_RESEARCH_CONTENT =
  '\'{"schemaVersion":1,"doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"autosave body"}]}]}}\'::jsonb';

/** Two sessions autosave one research entry, and two sessions reveal one revision. */
async function scenarioResearchAutosaveAndReveal() {
  const observationId = await queryValue(`
begin;
${asUser(OWNER)}
select api.create_observation(
  '${WORKSPACE}',
  '{"kind": "observation", "title": "CONCURRENCY_CANARY_RESEARCH_RACE"}'::jsonb,
  repeat('f', 64),
  'concurrency-research-race-obs'
) ->> 'id';
commit;
`);

  // 1. Same key, concurrent research creation → one entry, same identifier.
  const createSql = `
begin;
${asUser(OWNER)}
select research_api.create_research_entry(
  '${WORKSPACE}',
  jsonb_build_object(
    'entityRef', jsonb_build_object('type', 'observation', 'id', '${observationId}'),
    'type', 'hypothesis',
    'content', ${BE04_RESEARCH_CONTENT}
  ),
  repeat('7', 64),
  'concurrency-research-create'
) ->> 'id';
select pg_sleep(0.6);
commit;
`;
  const [c1, c2] = await runConcurrently([createSql, createSql]);
  const createdIds = [c1, c2]
    .filter((s) => s.code === 0)
    .map((s) => s.stdout.trim().split("\n")[0]);
  const entryRows = await queryValue(`
    select count(*) from public.research_entries
     where workspace_id = '${WORKSPACE}' and observation_id = '${observationId}';`);
  record(
    "concurrent same-key research creation yields one entry",
    createdIds.length === 2 &&
      createdIds[0] === createdIds[1] &&
      createdIds[0].length === 36 &&
      entryRows === "1",
    `ids=${createdIds.join(",") || "none"} rows=${entryRows}`,
  );

  // 2. Concurrent autosaves on one expectedVersion → one wins, one conflicts.
  const entryId = createdIds[0];
  const autosave = (text) => `
begin;
${asUser(OWNER)}
select research_api.update_research_entry(
  '${entryId}', 1,
  jsonb_build_object(
    'expectedVersion', 1,
    'content', '{"schemaVersion":1,"doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"${text}"}]}]}}'::jsonb
  )
) ->> 'version';
select pg_sleep(0.6);
commit;
`;
  const [u1, u2] = await runConcurrently([autosave("first"), autosave("second")]);
  const committed = [u1, u2].filter((s) => s.code === 0);
  const rejected = [u1, u2].filter((s) => s.code !== 0);
  const finalVersion = await queryValue(`
    select version from public.research_entries where id = '${entryId}';`);
  record(
    "concurrent autosaves on one expectedVersion serialise",
    committed.length === 1 &&
      rejected.length === 1 &&
      rejected[0].stderr.includes("stale_version") &&
      finalVersion === "2",
    `committed=${committed.length} rejected=${rejected.length} version=${finalVersion}`,
  );

  // 3. Concurrent reveals of one revision → both succeed, one reveal row.
  const revisionId = await queryValue(`
begin;
select private.publish_research_revision(
  '${WORKSPACE}', 'observation', '${observationId}',
  ${BE04_STAGE1_JSON}, ${BE04_STAGE2_JSON}, '{"fixture": "concurrency"}'::jsonb,
  'synthetic', 'fixture', 'v1', 1, null, '[]'::jsonb, true
) ->> 'revisionId';
commit;
`);
  const revealSql = `
begin;
${asUser(OWNER)}
select research_api.reveal_learning(
  '${WORKSPACE}', 'observation', '${observationId}', '${revisionId}'
) -> 'stage2' ->> 'state';
select pg_sleep(0.5);
commit;
`;
  const [r1, r2] = await runConcurrently([revealSql, revealSql]);
  const revealRows = await queryValue(`
    select count(*) from private.observation_reveals
     where observation_id = '${observationId}' and revision_id = '${revisionId}';`);
  record(
    "concurrent reveals of one revision are idempotent",
    r1.code === 0 && r2.code === 0 && revealRows === "1",
    `reveals=${revealRows} states=${r1.stdout.trim().split("\n")[0]},${r2.stdout.trim().split("\n")[0]}`,
  );

  await runSql(`
    delete from private.observation_reveals
     where workspace_id = '${WORKSPACE}' and observation_id = '${observationId}';
    delete from private.observation_revisions
     where workspace_id = '${WORKSPACE}' and observation_id = '${observationId}';
    delete from public.research_entries
     where workspace_id = '${WORKSPACE}' and observation_id = '${observationId}';
    delete from public.observations
     where workspace_id = '${WORKSPACE}' and id = '${observationId}';
    delete from private.idempotency_records
     where workspace_id = '${WORKSPACE}'
       and idempotency_key in ('concurrency-research-race-obs', 'concurrency-research-create');
  `);
}

async function scenarioConcurrentNoteUpdate() {
  const noteId = await queryValue(`
begin;
${asUser(OWNER)}
select workspace_api.create_note(
  '${WORKSPACE}',
  jsonb_build_object(
    'title', 'CONCURRENCY_CANARY_NOTE',
    'content', '{"schemaVersion":1,"doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"initial"}]}]}}'::jsonb
  ),
  repeat('a', 64),
  'concurrency-note-create'
) ->> 'id';
commit;
`);

  const update = (title) => `
begin;
${asUser(OWNER)}
select workspace_api.update_note(
  '${noteId}', 1,
  jsonb_build_object('expectedVersion', 1, 'title', '${title}')
) ->> 'version';
select pg_sleep(0.6);
commit;
`;
  const [first, second] = await runConcurrently([
    update("CANARY_NOTE_FIRST"),
    update("CANARY_NOTE_SECOND"),
  ]);
  const committed = [first, second].filter((session) => session.code === 0);
  const rejected = [first, second].filter((session) => session.code !== 0);
  const finalVersion = await queryValue(`select version from public.notes where id = '${noteId}';`);
  const finalTitle = await queryValue(`select title from public.notes where id = '${noteId}';`);

  record(
    "concurrent note updates on one expectedVersion serialise",
    committed.length === 1 &&
      rejected.length === 1 &&
      rejected[0].stderr.includes("stale_version") &&
      finalVersion === "2" &&
      ["CANARY_NOTE_FIRST", "CANARY_NOTE_SECOND"].includes(finalTitle),
    `committed=${committed.length} rejected=${rejected.length} version=${finalVersion} title=${finalTitle}`,
  );

  await runSql(`
    delete from public.notes where id = '${noteId}';
    delete from private.idempotency_records
     where workspace_id = '${WORKSPACE}' and idempotency_key = 'concurrency-note-create';
  `);
}

async function scenarioConcurrentChecklistReorder() {
  const checklistId = await queryValue(`
begin;
${asUser(OWNER)}
select workspace_api.create_checklist(
  '${WORKSPACE}', '{"title":"CONCURRENCY_CANARY_CHECKLIST"}'::jsonb,
  repeat('b', 64), 'concurrency-checklist-create'
) ->> 'id';
commit;
`);
  const itemA = await queryValue(`
begin;
${asUser(OWNER)}
select workspace_api.create_checklist_item(
  '${checklistId}', '{"title":"CANARY_ITEM_A"}'::jsonb, repeat('c', 64), 'concurrency-checklist-item-a'
) ->> 'id';
commit;
`);
  const itemB = await queryValue(`
begin;
${asUser(OWNER)}
select workspace_api.create_checklist_item(
  '${checklistId}', '{"title":"CANARY_ITEM_B"}'::jsonb, repeat('d', 64), 'concurrency-checklist-item-b'
) ->> 'id';
commit;
`);

  const reorder = (firstId, secondId) => `
begin;
${asUser(OWNER)}
select workspace_api.reorder_checklist_items(
  '${checklistId}', 1, jsonb_build_array('${firstId}', '${secondId}')
) ->> 'version';
select pg_sleep(0.6);
commit;
`;
  const [first, second] = await runConcurrently([
    reorder(itemA, itemB),
    reorder(itemB, itemA),
  ]);
  const committed = [first, second].filter((session) => session.code === 0);
  const rejected = [first, second].filter((session) => session.code !== 0);
  const finalVersion = await queryValue(`select version from public.checklists where id = '${checklistId}';`);
  const order = await queryValue(`
    select string_agg(title, ',' order by sort_order)
      from public.checklist_items where checklist_id = '${checklistId}';`);

  record(
    "concurrent checklist reorder serialises on the parent checklist",
    committed.length === 1 &&
      rejected.length === 1 &&
      rejected[0].stderr.includes("stale_version") &&
      finalVersion === "2" &&
      ["CANARY_ITEM_A,CANARY_ITEM_B", "CANARY_ITEM_B,CANARY_ITEM_A"].includes(order),
    `committed=${committed.length} rejected=${rejected.length} version=${finalVersion} order=${order}`,
  );

  await runSql(`
    delete from public.checklist_items where checklist_id = '${checklistId}';
    delete from public.checklists where id = '${checklistId}';
    delete from private.idempotency_records
     where workspace_id = '${WORKSPACE}'
       and idempotency_key in ('concurrency-checklist-create',
         'concurrency-checklist-item-a', 'concurrency-checklist-item-b');
  `);
}

const ATTACHMENT_INTENT_INPUT = "'{\"filename\":\"race.png\",\"mime\":\"image/png\",\"bytes\":68}'::jsonb";

async function createAttachmentIntent() {
  return queryValue(`
begin;
${asUser(OWNER)}
select workspace_api.create_attachment_intent(
  '${WORKSPACE}',
  jsonb_build_object('type', 'observation', 'id', '${LIGHT}'),
  ${ATTACHMENT_INTENT_INPUT}
) -> 'attachment' ->> 'id';
commit;
`);
}

async function scenarioFinalizeVersusRemove() {
  const attachmentId = await createAttachmentIntent();
  const finalizeSql = `
begin;
set local role service_role;
select workspace_api.finalize_attachment('${attachmentId}', '${OWNER}', 68, true, null) ->> 'state';
select pg_sleep(0.4);
commit;
`;
  const removeSql = `
begin;
set local role authenticated;
${asUser(OWNER)}
select workspace_api.remove_attachment('${attachmentId}') ->> 'state';
select pg_sleep(0.4);
commit;
`;
  // A third session holds the attachment row lock briefly so both contenders
  // queue before either performs the authoritative transition.
  const holder = runSql(`
begin;
select id from private.attachments where id = '${attachmentId}' for update;
select pg_sleep(1.0);
commit;
`);
  await sleep(120);
  const [finalize, remove] = await runConcurrently([finalizeSql, removeSql], 80);
  await holder;

  const state = await queryValue(`select upload_state from private.attachments where id = '${attachmentId}';`);
  const cleanupRows = await queryValue(`
    select count(*) from private.attachment_cleanup
     where attachment_id = '${attachmentId}' and state = 'pending';`);
  const finalizedFirst = finalize.code === 0 && finalize.stdout.includes("ready");
  const refusedAfterRemoval = finalize.code !== 0 && finalize.stderr.includes("attachment_removed");

  record(
    "finalize-vs-remove interleaving never resurrects a removed attachment",
    remove.code === 0 && (finalizedFirst || refusedAfterRemoval) && state === "deleting" && cleanupRows === "1",
    `finalize=${finalizedFirst ? "ready-then-removed" : refusedAfterRemoval ? "refused-after-removal" : "unexpected"} state=${state} cleanup=${cleanupRows}`,
  );

  await runSql(`
    delete from private.attachment_cleanup where attachment_id = '${attachmentId}';
    delete from private.attachments where id = '${attachmentId}';
  `);
}

async function scenarioCleanupVersusFinalize() {
  const attachmentId = await createAttachmentIntent();
  await runSql(`
begin;
set local role authenticated;
${asUser(OWNER)}
select workspace_api.remove_attachment('${attachmentId}');
commit;
`);
  const cleanupId = await queryValue(`
    select id from private.attachment_cleanup where attachment_id = '${attachmentId}';`);

  const finalizeSql = `
begin;
set local role service_role;
select workspace_api.finalize_attachment('${attachmentId}', '${OWNER}', 68, true, null) ->> 'state';
select pg_sleep(0.5);
commit;
`;
  const completeSql = `
begin;
set local role service_role;
select workspace_api.complete_attachment_cleanup('${cleanupId}', '${OWNER}', true, null) ->> 'state';
select pg_sleep(0.5);
commit;
`;
  const [finalize, complete] = await runConcurrently([finalizeSql, completeSql], 60);
  const metadata = await queryValue(`select count(*) from private.attachments where id = '${attachmentId}';`);
  const cleanupState = await queryValue(`select state from private.attachment_cleanup where id = '${cleanupId}';`);

  record(
    "cleanup completion and finalization cannot both succeed on a removed intent",
    finalize.code !== 0 &&
      complete.code === 0 &&
      complete.stdout.includes("complete") &&
      metadata === "0" &&
      cleanupState === "complete",
    `finalize_exit=${finalize.code} complete_exit=${complete.code} metadata=${metadata} cleanup_state=${cleanupState}`,
  );

  await runSql(`delete from private.attachment_cleanup where id = '${cleanupId}';`);
}

const BE06_ACTOR = "77777777-7777-4777-8777-777777777771";
const BE06_NONCE = "030405060708090a0b0c0d0e";
const BE06_TAG = "1002030405060708090a0b0c0d0e0f10";

async function prepareBe06CredentialActor() {
  await runSql(`
    insert into auth.users (id, aud, role, email)
    values ('${BE06_ACTOR}', 'authenticated', 'authenticated', 'be06.concurrency@symposium.local')
    on conflict (id) do nothing;
    delete from private.user_credentials where user_id = '${BE06_ACTOR}';
  `);
}

async function cleanupBe06CredentialActor() {
  await runSql(`
    delete from private.user_credentials where user_id = '${BE06_ACTOR}';
    delete from auth.users where id = '${BE06_ACTOR}';
  `);
}

async function scenarioCredentialReplacementRace() {
  await prepareBe06CredentialActor();
  await runSql(`
begin;
set local role service_role;
select account_api.save_credential('${BE06_ACTOR}', 'exa',
  '\\xaa0102030405060708'::bytea, '\\x${BE06_NONCE}'::bytea, '\\x${BE06_TAG}'::bytea,
  1, 'aes-256-gcm', 'tail', null);
commit;
`);
  const auditBefore = Number(
    await queryValue(`
      select count(*) from private.audit_logs
       where actor_id = '${BE06_ACTOR}' and target_type = 'user_credential';`),
  );
  const replacement = (keyHex) => `
begin;
set local role service_role;
select account_api.save_credential('${BE06_ACTOR}', 'exa',
  '\\x${keyHex}'::bytea, '\\x${BE06_NONCE}'::bytea, '\\x${BE06_TAG}'::bytea,
  1, 'aes-256-gcm', 'tail', 1);
select pg_sleep(0.5);
commit;
`;
  const [first, second] = await runConcurrently(
    [replacement("bb0102030405060708"), replacement("cc0102030405060708")],
    60,
  );
  const successes = [first, second].filter((session) => session.code === 0);
  const failures = [first, second].filter((session) => session.code !== 0);
  const rowCount = await queryValue(`
    select count(*) from private.user_credentials
     where user_id = '${BE06_ACTOR}' and provider = 'exa';`);
  const version = await queryValue(`
    select version from private.user_credentials
     where user_id = '${BE06_ACTOR}' and provider = 'exa';`);
  const auditAfter = Number(
    await queryValue(`
      select count(*) from private.audit_logs
       where actor_id = '${BE06_ACTOR}' and target_type = 'user_credential';`),
  );
  const conflict = failures.length === 1 && failures[0].stderr.includes("stale_version");

  record(
    "concurrent credential replacements at one expectedVersion serialize to one update",
    successes.length === 1 && conflict && rowCount === "1" && version === "2" &&
      auditAfter - auditBefore === 1,
    `successes=${successes.length} row=${rowCount} version=${version} audit_delta=${auditAfter - auditBefore}`,
  );

  await cleanupBe06CredentialActor();
}

async function scenarioCredentialUpdateVersusRemoval() {
  await prepareBe06CredentialActor();
  await runSql(`
begin;
set local role service_role;
select account_api.save_credential('${BE06_ACTOR}', 'groq',
  '\\xdd0102030405060708'::bytea, '\\x${BE06_NONCE}'::bytea, '\\x${BE06_TAG}'::bytea,
  1, 'aes-256-gcm', 'tail', null);
commit;
`);
  const updateSql = `
begin;
set local role service_role;
select account_api.save_credential('${BE06_ACTOR}', 'groq',
  '\\xee0102030405060708'::bytea, '\\x${BE06_NONCE}'::bytea, '\\x${BE06_TAG}'::bytea,
  1, 'aes-256-gcm', 'tail', null);
select pg_sleep(0.3);
commit;
`;
  const removeSql = `
begin;
set local role service_role;
select account_api.delete_credential('${BE06_ACTOR}', 'groq', null);
select pg_sleep(0.3);
commit;
`;
  const [update, remove] = await runConcurrently([updateSql, removeSql], 60);
  const state = await queryJson(`
    select jsonb_build_object(
      'rows', (select count(*) from private.user_credentials
                where user_id = '${BE06_ACTOR}' and provider = 'groq'),
      'version', (select coalesce(max(version), 0) from private.user_credentials
                   where user_id = '${BE06_ACTOR}' and provider = 'groq')
    );`);
  const consistent =
    (state.rows === 0) || (state.rows === 1 && state.version === 1);

  record(
    "credential replacement and removal serialize without corrupting the row",
    update.code === 0 && remove.code === 0 && consistent,
    `rows=${state.rows} version=${state.version}`,
  );

  await cleanupBe06CredentialActor();
}

async function scenarioSponsorGrantRevokeRace() {
  const target = "22222222-2222-4222-8222-222222222222";
  await runSql(`
    delete from private.sponsor_grants
     where user_id = '${target}' and provider = 'exa';
  `);
  await runSql(`
    insert into private.admin_roles (user_id, role)
    values ('${OWNER}', 'admin')
    on conflict (user_id) do nothing;
  `);
  const auditBefore = Number(
    await queryValue(`
      select count(*) from private.audit_logs
       where target_type = 'sponsor_grant' and target_id = '${target}';`),
  );
  const grantSql = `
begin;
set local role authenticated;
${asUser(OWNER)}
select admin_api.upsert_sponsor_grant('${target}',
  '{"provider":"exa","active":true,"dailyUnits":3,"monthlyUnits":50,"concurrencyLimit":1}'::jsonb);
select pg_sleep(0.5);
commit;
`;
  const revokeSql = `
begin;
set local role authenticated;
${asUser(OWNER)}
select admin_api.upsert_sponsor_grant('${target}',
  '{"provider":"exa","active":false}'::jsonb);
select pg_sleep(0.5);
commit;
`;
  const [grant, revoke] = await runConcurrently([grantSql, revokeSql], 60);
  const state = await queryJson(`
    select jsonb_build_object(
      'rows', (select count(*) from private.sponsor_grants
                where user_id = '${target}' and provider = 'exa'),
      'version', (select coalesce(max(version), 0) from private.sponsor_grants
                   where user_id = '${target}' and provider = 'exa')
    );`);
  const auditAfter = Number(
    await queryValue(`
      select count(*) from private.audit_logs
       where target_type = 'sponsor_grant' and target_id = '${target}';`),
  );

  record(
    "concurrent sponsorship grant and revocation keep one effective serialized row",
    grant.code === 0 && revoke.code === 0 && state.rows === 1 && state.version === 2 &&
      auditAfter - auditBefore === 2,
    `rows=${state.rows} version=${state.version} audit_delta=${auditAfter - auditBefore}`,
  );

  await runSql(`
    delete from private.sponsor_grants
     where user_id = '${target}' and provider = 'exa';
  `);
}

async function scenarioAdminSettingsRace() {
  await runSql(`
    insert into private.admin_roles (user_id, role)
    values ('${OWNER}', 'admin')
    on conflict (user_id) do nothing;
  `);
  const before = await queryJson(`
    select jsonb_build_object(
      'version', version,
      'config', config
    ) from private.admin_settings where key = 'providers';`);
  const auditBefore = Number(
    await queryValue(`
      select count(*) from private.audit_logs
       where action = 'admin.settings.updated';`),
  );
  const configA = {
    ...before.config,
    exa: { ...before.config.exa, enabled: !before.config.exa.enabled },
  };
  const configB = {
    ...before.config,
    groq: { ...before.config.groq, enabled: !before.config.groq.enabled },
  };
  const updateSql = (config) => `
begin;
set local role authenticated;
${asUser(OWNER)}
select admin_api.update_admin_settings('providers', ${before.version},
  '${JSON.stringify(config)}'::jsonb);
select pg_sleep(0.5);
commit;
`;
  const [first, second] = await runConcurrently(
    [updateSql(configA), updateSql(configB)],
    60,
  );
  const successes = [first, second].filter((session) => session.code === 0);
  const failures = [first, second].filter((session) => session.code !== 0);
  const after = await queryJson(`
    select jsonb_build_object('version', version) from private.admin_settings
     where key = 'providers';`);
  const auditAfter = Number(
    await queryValue(`
      select count(*) from private.audit_logs
       where action = 'admin.settings.updated';`),
  );

  record(
    "concurrent administrative settings updates at one version reject the loser",
    successes.length === 1 && failures.length === 1 &&
      failures[0].stderr.includes("stale_version") &&
      after.version === before.version + 1 &&
      auditAfter - auditBefore === 1,
    `successes=${successes.length} version=${before.version}->${after.version} audit_delta=${auditAfter - auditBefore}`,
  );

  await runSql(`
    delete from private.admin_roles where user_id = '${OWNER}';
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
  await scenarioArchivalBeatsRelationshipCreation();
  await scenarioRelationshipBeatsArchival();
  await scenarioConcurrentPublication();
  await scenarioResearchAutosaveAndReveal();
  await scenarioConcurrentNoteUpdate();
  await scenarioConcurrentChecklistReorder();
  await scenarioFinalizeVersusRemove();
  await scenarioCleanupVersusFinalize();
  await scenarioCredentialReplacementRace();
  await scenarioCredentialUpdateVersusRemoval();
  await scenarioSponsorGrantRevokeRace();
  await scenarioAdminSettingsRace();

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
