-- =============================================================================
-- BE-01 / pgTAP 05 — restricted-role authorization (RLS and grants)
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(28);

-- ---------------------------------------------------------------------------
-- Anonymous role: no read, no write, no RPC
-- ---------------------------------------------------------------------------

set local role anon;

select throws_ok(
  $sql$select count(*) from public.observations$sql$,
  '42501', null,
  'an anonymous caller has no read privilege on observations'
);

select throws_ok(
  $sql$select count(*) from public.connections$sql$,
  '42501', null,
  'an anonymous caller has no read privilege on connections'
);

select throws_ok(
  $sql$insert into public.observations
         (workspace_id, created_by, kind, origin, title)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'standard', 'manual', 'anonymous write')$sql$,
  '42501', null,
  'an anonymous caller cannot insert a node'
);

select throws_ok(
  $sql$select api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                               'observation',
                               '10000000-0000-4000-8000-000000000001')$sql$,
  '42501', null,
  'an anonymous caller cannot execute the learning RPC'
);

select throws_ok(
  $sql$select api.create_observation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                                     '{"kind": "observation", "title": "anon"}'::jsonb,
                                     repeat('f', 64), 'anon-key-00001')$sql$,
  '42501', null,
  'an anonymous caller cannot execute the create RPC'
);

reset role;

-- ---------------------------------------------------------------------------
-- Authenticated user A
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  (select count(*)::integer from public.observations),
  6,
  'user A sees only their own six observations'
);

select is(
  (select count(*)::integer from public.connections),
  5,
  'user A sees only their own five connections'
);

select is(
  (select count(*)::integer from public.connection_members),
  11,
  'user A sees only their own membership rows'
);

select is(
  (select count(*)::integer from public.observations
    where workspace_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  0,
  'user A cannot see workspace B observations'
);

select is(
  (select count(*)::integer from public.workspaces),
  1,
  'user A sees exactly one workspace'
);

select is(
  (select count(*)::integer from public.profiles),
  1,
  'user A sees exactly one profile'
);

select is(
  (select count(*)::integer from public.profiles
    where user_id = '22222222-2222-4222-8222-222222222222'),
  0,
  'user A cannot see another profile'
);

select is(
  (select count(*)::integer from public.graph_layouts),
  1,
  'user A sees only their own layout'
);

select is(
  (select count(*)::integer from public.research_entries),
  1,
  'user A sees only their own personal research'
);

with updated as (
  update public.profiles
     set bio = 'cross-user write attempt'
   where user_id = '22222222-2222-4222-8222-222222222222'
  returning 1
)
select is(
  (select count(*)::integer from updated),
  0,
  'user A cannot update another profile'
);

select throws_ok(
  $sql$insert into public.observations
         (workspace_id, created_by, kind, origin, title)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'standard', 'manual', 'direct write')$sql$,
  '42501', null,
  'a direct node insert is refused without the RPC'
);

select throws_ok(
  $sql$update public.observations set title = 'tampered'$sql$,
  '42501', null,
  'a direct node update is refused without the RPC'
);

select throws_ok(
  $sql$delete from public.connections$sql$,
  '42501', null,
  'a direct relationship delete is refused without the RPC'
);

select throws_ok(
  $sql$select count(*) from private.observation_revisions$sql$,
  '42501', null,
  'a browser role cannot read private revisions'
);

select throws_ok(
  $sql$select private.require_workspace_member('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$sql$,
  '42501', null,
  'the internal membership assertion is not callable from the browser role'
);

select throws_ok(
  $sql$select api.get_learning('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                               'observation',
                               '10000000-0000-4000-8000-0000000000b1')$sql$,
  'SY003', null,
  'the learning RPC refuses another workspace'
);

select throws_ok(
  $sql$select api.get_graph_snapshot('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')$sql$,
  'SY003', null,
  'the graph RPC refuses another workspace'
);

select throws_ok(
  $sql$select api.reveal_learning('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                                  'observation',
                                  '10000000-0000-4000-8000-0000000000b1',
                                  '50000000-0000-4000-8000-000000000001')$sql$,
  'SY003', null,
  'a reveal cannot cross the workspace boundary'
);

reset role;

-- ---------------------------------------------------------------------------
-- Authenticated user B
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  (select count(*)::integer from public.observations),
  2,
  'user B sees only their own two observations'
);

select is(
  (select count(*)::integer from public.connections),
  1,
  'user B sees only their own single relationship'
);

select is(
  (select count(*)::integer from public.profiles),
  1,
  'user B sees exactly one profile'
);

select throws_ok(
  $sql$select api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                               'observation',
                               '10000000-0000-4000-8000-000000000001')$sql$,
  'SY003', null,
  'user B cannot read workspace A learning'
);

select is(
  (select api.get_learning('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                           'observation',
                           '10000000-0000-4000-8000-0000000000b1')
            -> 'stage2' ->> 'state'),
  'not_generated',
  'user B can read their own learning projection'
);

reset role;

select * from finish();
rollback;
