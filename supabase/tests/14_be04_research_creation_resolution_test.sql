-- =============================================================================
-- BE-04 integration / pgTAP 14 — read-only research creation resolution
-- -----------------------------------------------------------------------------
-- Covers `research_api.resolve_research_creation` (migration 014), the server
-- counterpart of the additive FE-04 `ResearchRepository.resolveCreateEntry`
-- contract: unused | created | missing, actor + workspace scoped, side-effect
-- free, rejected for anon/unauthenticated/invalid keys, and only `create:research`
-- ledger records are considered.
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(24);

reset role;
insert into auth.users (id, aud, role, email)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'r14.member@symposium.local')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'member')
on conflict do nothing;

-- Function privileges and hardening ------------------------------------------

select is(
  has_function_privilege('authenticated', 'research_api.resolve_research_creation(uuid,text)', 'EXECUTE'),
  true,
  'authenticated may execute the research_api resolution wrapper'
);

select is(
  has_function_privilege('anon', 'research_api.resolve_research_creation(uuid,text)', 'EXECUTE'),
  false,
  'anon may not execute the resolution wrapper'
);

select is(
  (select prosecdef from pg_proc
    where oid = 'research_api.resolve_research_creation(uuid,text)'::regprocedure),
  true,
  'the research_api wrapper is security definer'
);

select is(
  (select prosecdef from pg_proc
    where oid = 'api.resolve_research_creation(uuid,text)'::regprocedure),
  true,
  'the api function is security definer'
);

set local role anon;

select throws_ok(
  $sql$select research_api.resolve_research_creation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-unused-1')$sql$,
  '42501', null,
  'anon direct execution is refused'
);

reset role;

set local role authenticated;
set local request.jwt.claims = '{"role": "authenticated"}';

select throws_ok(
  $sql$select research_api.resolve_research_creation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-unused-1')$sql$,
  'SY001', null,
  'a session without a verified subject cannot resolve creation keys'
);

-- Unused, invalid and created resolutions ------------------------------------

set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-unused-1'
  ) ->> 'status',
  'unused',
  'an unknown creation key resolves as unused'
);

select throws_ok(
  $sql$select research_api.resolve_research_creation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'short')$sql$,
  'SY006', null,
  'a too-short idempotency key is rejected'
);

select throws_ok(
  $sql$select research_api.resolve_research_creation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'has space key 123')$sql$,
  'SY006', null,
  'an idempotency key with unsupported characters is rejected'
);

select set_config(
  'r14.entry',
  (research_api.create_research_entry(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object(
      'entityRef', jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001'),
      'type', 'hypothesis',
      'content', jsonb_build_object(
        'schemaVersion', 1,
        'doc', jsonb_build_object('type', 'doc', 'content', jsonb_build_array())
      )
    ),
    repeat('e', 64), 'be04-resolve-created-1'
  ) ->> 'id'),
  true
);

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1'
  ) ->> 'status',
  'created',
  'a committed creation key resolves as created'
);

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1'
  ) -> 'entry' ->> 'id',
  current_setting('r14.entry'),
  'the created resolution returns the original research entry'
);

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1'
  ) -> 'entry' -> 'entityRef' ->> 'type',
  'observation',
  'the resolved entry carries its entity reference'
);

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1'
  ) ->> 'entryId',
  current_setting('r14.entry'),
  'the created resolution reports the entry id'
);

-- Read-only guarantee ---------------------------------------------------------

reset role;

select is(
  (select count(*)::integer from private.idempotency_records
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'),
  1,
  'resolving creation keys never adds or rotates idempotency records'
);

-- Actor and workspace scoping --------------------------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated"}';

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1'
  ) ->> 'status',
  'unused',
  'another workspace member cannot resolve the creator idempotency key'
);

set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select throws_ok(
  $sql$select research_api.resolve_research_creation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1')$sql$,
  'SY003', null,
  'a non-member cannot resolve keys in another workspace'
);

select is(
  research_api.resolve_research_creation(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'be04-resolve-created-1'
  ) ->> 'status',
  'unused',
  'the same key in another workspace resolves as unused'
);

-- Missing result, non-create operations and deletion ----------------------------

reset role;
insert into private.idempotency_records (
  workspace_id, user_id, operation, idempotency_key, request_hash, result_table, result_id
)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
  'create:research', 'be04-resolve-missing-1', repeat('f', 64),
  'research_entries', '79000000-0000-4000-8000-000000000001'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-missing-1'
  ) ->> 'status',
  'missing',
  'a consumed key whose entry no longer exists resolves as missing'
);

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-missing-1'
  ) ->> 'entryId',
  '79000000-0000-4000-8000-000000000001',
  'the missing resolution reports the recorded entry id'
);

reset role;
insert into private.idempotency_records (
  workspace_id, user_id, operation, idempotency_key, request_hash, result_table, result_id
)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111',
  'delete:research', 'be04-resolve-delete-1', repeat('1', 64),
  'research_entries', current_setting('r14.entry')::uuid
);

set local role authenticated;

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-delete-1'
  ) ->> 'status',
  'unused',
  'only create:research ledger records are resolved'
);

select is(
  (research_api.delete_research_entry(
    current_setting('r14.entry')::uuid, 1, 'be04-resolve-delete-entry-1', repeat('2', 64)
  ) ->> 'deleted')::boolean,
  true,
  'the created entry can be deleted through the versioned delete RPC'
);

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1'
  ) ->> 'status',
  'missing',
  'resolving a create key after deletion reports missing'
);

select is(
  research_api.resolve_research_creation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be04-resolve-created-1'
  ) ->> 'entryId',
  current_setting('r14.entry'),
  'the post-delete resolution keeps the original entry id'
);

reset role;

select is(
  (select count(*)::integer from private.idempotency_records
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
      and operation = 'create:research'
      and idempotency_key = 'be04-resolve-created-1'),
  1,
  'resolution never mutates the create:research ledger record'
);

select * from finish();
rollback;

