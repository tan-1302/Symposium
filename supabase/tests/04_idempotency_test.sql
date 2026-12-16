-- =============================================================================
-- BE-01 / pgTAP 04 — idempotency scope, replay, conflict and retention
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(27);

-- BE-01-R1 / F4: the idempotency ledger is deny-by-default for browser roles
-- and reachable only by privileged callers, matching every other private table.
select is(
  (select relrowsecurity from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private' and c.relname = 'idempotency_records'),
  true,
  'private.idempotency_records has row level security enabled'
);

select is(
  has_table_privilege('authenticated', 'private.idempotency_records', 'SELECT'),
  false,
  'the browser role has no read privilege on the idempotency ledger'
);

select is(
  has_table_privilege('service_role', 'private.idempotency_records', 'SELECT'),
  true,
  'the server role can read the ledger like the other private tables'
);

select is(
  (select outcome from private.begin_idempotent(
     'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
     '11111111-1111-4111-8111-111111111111',
     'create:observation', 'ledger-key-0001', repeat('1', 64),
     'observations', '10000000-0000-4000-8000-000000000001')),
  'created',
  'the first registration of a scope is created'
);

select is(
  (select result_id from private.begin_idempotent(
     'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
     '11111111-1111-4111-8111-111111111111',
     'create:observation', 'ledger-key-0001', repeat('1', 64),
     'observations', '10000000-0000-4000-8000-000000000002')),
  '10000000-0000-4000-8000-000000000001'::uuid,
  'a replay returns the original result id, not the new candidate'
);

select throws_ok(
  $sql$select * from private.begin_idempotent(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '11111111-1111-4111-8111-111111111111',
         'create:observation', 'ledger-key-0001', repeat('2', 64),
         'observations', '10000000-0000-4000-8000-000000000003')$sql$,
  'SY004', null,
  'a reused key with a different request hash is a conflict'
);

select throws_ok(
  $sql$select * from private.begin_idempotent(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '11111111-1111-4111-8111-111111111111',
         'create:observation', 'short', repeat('1', 64),
         'observations', null)$sql$,
  'SY006', null,
  'an out-of-contract idempotency key is rejected'
);

select throws_ok(
  $sql$select * from private.begin_idempotent(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '11111111-1111-4111-8111-111111111111',
         'create:observation', 'ledger-key-0002', 'not-a-hash',
         'observations', null)$sql$,
  'SY006', null,
  'a non-canonical request hash is rejected'
);

select throws_ok(
  $sql$select * from private.begin_idempotent(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '11111111-1111-4111-8111-111111111111',
         'create:unknown', 'ledger-key-0003', repeat('1', 64),
         'observations', null)$sql$,
  'SY006', null,
  'an unknown idempotency operation is rejected'
);

select is(
  (select outcome from private.begin_idempotent(
     'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
     '22222222-2222-4222-8222-222222222222',
     'create:observation', 'ledger-key-0001', repeat('3', 64),
     'observations', '10000000-0000-4000-8000-0000000000b1')),
  'created',
  'the same key in another tenant scope is independent'
);

select throws_ok(
  $sql$insert into private.idempotency_records
         (workspace_id, user_id, operation, idempotency_key,
          request_hash, result_table, result_id, expires_at)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'create:observation', 'retention-key-001', repeat('4', 64),
               'observations', '10000000-0000-4000-8000-000000000001',
               now() + interval '1 day')$sql$,
  '23514', null,
  'the retention policy cannot be shorter than 30 days'
);

insert into private.idempotency_records (
  workspace_id, user_id, operation, idempotency_key, request_hash,
  result_table, result_id, created_at, expires_at
) values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  'create:observation', 'expired-key-0001', repeat('5', 64),
  'observations', '10000000-0000-4000-8000-000000000001',
  now() - interval '60 days', now() - interval '30 days'
);

select is(private.purge_expired_idempotency(), 1,
  'retention cleanup removes the expired record');

select is(
  (select count(*)::integer from private.idempotency_records
    where idempotency_key = 'expired-key-0001'),
  0,
  'the expired record is gone'
);

select is(
  (select count(*)::integer from public.observations
    where id = '10000000-0000-4000-8000-000000000001'),
  1,
  'retention cleanup never deletes the entity it points at'
);

-- ---------------------------------------------------------------------------
-- Create / replay / conflict through the authenticated RPC
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

create temp table idempotency_probe on commit drop as
select api.create_observation(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"kind": "observation", "title": "Replay probe"}'::jsonb,
         repeat('6', 64), 'rpc-key-0000001') as first_create;

select is(
  (select first_create ->> 'id' from idempotency_probe),
  (select api.create_observation(
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            '{"kind": "observation", "title": "Replay probe"}'::jsonb,
            repeat('6', 64), 'rpc-key-0000001') ->> 'id'),
  'the same key and request returns the original observation'
);

select is(
  (select count(*)::integer from public.observations o
    where o.title = 'Replay probe'),
  1,
  'the replayed request did not create a second observation'
);

select throws_ok(
  $sql$select api.create_observation(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"kind": "observation", "title": "Different request"}'::jsonb,
         repeat('7', 64), 'rpc-key-0000001')$sql$,
  'SY004', null,
  'a reused key with a different request is a typed conflict'
);

select throws_ok(
  $sql$select api.create_observation(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"kind": "observation", "title": "   "}'::jsonb,
         repeat('8', 64), 'failed-key-0001')$sql$,
  'SY005', null,
  'an invalid create fails validation'
);

reset role;

select is(
  (select count(*)::integer from private.idempotency_records r
    where r.idempotency_key = 'failed-key-0001'),
  0,
  'a failed create leaves no idempotency record behind'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

-- ---------------------------------------------------------------------------
-- Versioned personal-research mutation
-- ---------------------------------------------------------------------------

create temp table research_probe on commit drop as
select api.create_research_entry(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"entityRef": {"type": "observation", "id": "10000000-0000-4000-8000-000000000001"},
    "type": "hypothesis",
    "content": {"schemaVersion": 1, "doc": {"type": "doc", "content": [
      {"type": "paragraph", "content": [{"type": "text", "text": "Version probe"}]}]}}}'::jsonb,
  repeat('9', 64), 'research-key-0001') as entry;

select is(
  (select (entry ->> 'version')::integer from research_probe),
  1,
  'a created research entry starts at version 1'
);

select is(
  (select api.update_research_entry(
            (select entry ->> 'id' from research_probe)::uuid,
            1,
            '{"expectedVersion": 1, "content": {"schemaVersion": 1, "doc": {"type": "doc", "content": [
               {"type": "paragraph", "content": [{"type": "text", "text": "Updated"}]}]}}}'::jsonb
          ) ->> 'version'),
  '2',
  'an update with the current version increments the version'
);

select throws_ok(
  $sql$select api.update_research_entry(
         (select entry ->> 'id' from research_probe)::uuid,
         1,
         '{"expectedVersion": 1, "content": {"schemaVersion": 1, "doc": {"type": "doc", "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": "Stale"}]}]}}}'::jsonb)$sql$,
  'SY004', null,
  'a stale update is rejected instead of discarding the newer edit'
);

select throws_ok(
  $sql$select api.delete_research_entry(
         (select entry ->> 'id' from research_probe)::uuid, 1, null, null)$sql$,
  'SY004', null,
  'a stale delete is rejected'
);

select is(
  (select api.delete_research_entry(
            (select entry ->> 'id' from research_probe)::uuid, 2,
            'delete-key-000001', repeat('a', 64)) ->> 'deleted'),
  'true',
  'a delete with the current version succeeds'
);

select is(
  (select api.delete_research_entry(
            (select entry ->> 'id' from research_probe)::uuid, 2,
            'delete-key-000001', repeat('a', 64)) ->> 'deleted'),
  'true',
  'a replayed delete returns the original success'
);

select throws_ok(
  $sql$select api.delete_research_entry(
         '70000000-0000-4000-8000-000000000001', 5, null, null)$sql$,
  'SY004', null,
  'deleting at the wrong version is a conflict'
);

reset role;

-- Another workspace cannot delete or update the entry.
set local role authenticated;
set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select throws_ok(
  $sql$select api.delete_research_entry(
         '70000000-0000-4000-8000-000000000001', 1, null, null)$sql$,
  'SY003', null,
  'another workspace sees the entry as absent'
);

reset role;

select * from finish();
rollback;
