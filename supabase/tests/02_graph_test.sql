-- =============================================================================
-- BE-01 / pgTAP 02 — core graph, tenant isolation and relationship integrity
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(26);

select is(
  (select count(*)::integer from public.observations
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  6,
  'workspace A holds six observations'
);

select is(
  (select count(*)::integer from public.observations
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and kind = 'self_observation'),
  2,
  'workspace A holds two Self-Observations'
);

select is(
  (select count(*)::integer from public.connections
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and kind = 'self_string'),
  2,
  'workspace A holds two Self-Strings'
);

select is(
  (select count(*)::integer
     from public.connection_members
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and connection_id = '20000000-0000-4000-8000-000000000010'),
  3,
  'the seeded Connection is genuinely three-member'
);

select is(
  (select array_agg(ordinal order by ordinal)
     from public.connection_members
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and connection_id = '20000000-0000-4000-8000-000000000010'),
  array[0, 1, 2],
  'member ordinals are contiguous and ordered'
);

select is(
  (select count(*)::integer
     from public.connections c
    where c.kind = 'self_string'
      and (select count(*) from public.connection_members m
            where m.workspace_id = c.workspace_id
              and m.connection_id = c.id) <> 2),
  0,
  'every Self-String has exactly two members'
);

select is(
  (select count(*)::integer
     from public.connections c
    where c.kind = 'structured'
      and (select count(*) from public.connection_members m
            where m.workspace_id = c.workspace_id
              and m.connection_id = c.id) < 2),
  0,
  'every structured Connection has at least two members'
);

select throws_ok(
  $sql$insert into public.observations
         (workspace_id, created_by, kind, origin, title)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'standard', 'self_observation', 'inconsistent')$sql$,
  '23514', null,
  'a formal node cannot carry the personal origin'
);

select throws_ok(
  $sql$insert into public.observations
         (workspace_id, created_by, kind, origin, title, raw_context)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'standard', 'manual', 'formal with raw context',
               '{"schemaVersion": 1, "doc": {"type": "doc"}}'::jsonb)$sql$,
  '23514', null,
  'raw context may not be attached to a formal node'
);

select throws_ok(
  $sql$insert into public.observations
         (workspace_id, created_by, kind, origin, title)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'standard', 'manual', '   ')$sql$,
  '23514', null,
  'a blank title is rejected'
);

select throws_ok(
  $sql$insert into public.observations
         (workspace_id, created_by, kind, origin, title, tags)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'standard', 'manual', 'duplicate tags', '{optics,Optics}')$sql$,
  '23514', null,
  'case-insensitive duplicate tags are rejected'
);

select throws_ok(
  $sql$insert into public.connections
         (workspace_id, created_by, kind, title)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'self_string', 'missing personal fields')$sql$,
  '23514', null,
  'a Self-String requires personal rationale and style'
);

select throws_ok(
  $sql$insert into public.connection_members
         (workspace_id, connection_id, observation_id, ordinal)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '20000000-0000-4000-8000-000000000001',
               '10000000-0000-4000-8000-0000000000b1', 5)$sql$,
  '23503', null,
  'a cross-workspace member is rejected by the tenant foreign key'
);

select throws_ok(
  $sql$insert into public.connection_members
         (workspace_id, connection_id, observation_id, ordinal)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '20000000-0000-4000-8000-000000000001',
               '10000000-0000-4000-8000-000000000005', 1)$sql$,
  '23505', null,
  'an already used ordinal is rejected'
);

select is(
  private.connection_membership_violation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000001'),
  null,
  'the validator accepts a valid two-member Connection'
);

-- A one-member Self-String must fail when the deferred guard runs at COMMIT.
select throws_ok(
  $sql$
    do $do$
    begin
      insert into public.connections (
        id, workspace_id, created_by, kind, title, rationale, style
      ) values (
        'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '11111111-1111-4111-8111-111111111111',
        'self_string', 'one member', 'probe rationale',
        '{"tone": "normal", "weight": 1, "dash": "dashed"}'::jsonb
      );
      insert into public.connection_members (
        workspace_id, connection_id, observation_id, ordinal
      ) values (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
        '10000000-0000-4000-8000-000000000001', 0
      );
      set constraints all immediate;
    end
    $do$;
  $sql$,
  'SY005', null,
  'the deferred guard rejects a one-member Self-String at COMMIT'
);

select throws_ok(
  $sql$
    do $do$
    begin
      insert into public.connections (
        id, workspace_id, created_by, kind, title
      ) values (
        'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '11111111-1111-4111-8111-111111111111',
        'structured', 'one member structured'
      );
      insert into public.connection_members (
        workspace_id, connection_id, observation_id, ordinal
      ) values (
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
        '10000000-0000-4000-8000-000000000001', 0
      );
      set constraints all immediate;
    end
    $do$;
  $sql$,
  'SY005', null,
  'the deferred guard rejects a one-member structured Connection at COMMIT'
);

select throws_ok(
  $sql$
    do $do$
    begin
      insert into public.connections (
        id, workspace_id, created_by, kind, title
      ) values (
        'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '11111111-1111-4111-8111-111111111111',
        'structured', 'gapped ordinals'
      );
      insert into public.connection_members (
        workspace_id, connection_id, observation_id, ordinal
      ) values
        ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
         '10000000-0000-4000-8000-000000000001', 0),
        ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
         '10000000-0000-4000-8000-000000000002', 2);
      set constraints all immediate;
    end
    $do$;
  $sql$,
  'SY005', null,
  'a gap in member ordinals is rejected at COMMIT'
);

select throws_ok(
  $sql$delete from public.observations
        where id = '10000000-0000-4000-8000-000000000001'$sql$,
  '23503', null,
  'a node that is a relationship member cannot be deleted silently'
);

-- RPC-level validation and DTO mapping as the authenticated owner.
set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select throws_ok(
  $sql$select api.create_connection(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"kind": "self-string", "memberIds": ["10000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000001"], "rationale": "same node twice"}'::jsonb,
         repeat('a', 64), 'dup-member-key-0001')$sql$,
  'SY005', null,
  'the create RPC rejects duplicate members'
);

select throws_ok(
  $sql$select api.create_connection(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"kind": "self-string", "memberIds": ["10000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-0000000000b1"], "rationale": "cross tenant"}'::jsonb,
         repeat('b', 64), 'cross-member-key-0001')$sql$,
  'SY005', null,
  'the create RPC rejects a member from another workspace'
);

-- BE-01-R1 / F1: a missing or null `kind` must be rejected, never coerced.
select throws_ok(
  $sql$select api.create_observation(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"title": "no kind supplied"}'::jsonb,
         repeat('d', 64), 'missing-kind-obs-01')$sql$,
  'SY005', null,
  'create_observation rejects a missing kind instead of coercing it'
);

select throws_ok(
  $sql$select api.create_observation(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"kind": null, "title": "null kind"}'::jsonb,
         repeat('e', 64), 'null-kind-obs-0001')$sql$,
  'SY005', null,
  'create_observation rejects a null kind instead of coercing it'
);

select throws_ok(
  $sql$select api.create_connection(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"memberIds": ["10000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000002"], "rationale": "r"}'::jsonb,
         repeat('f', 64), 'missing-kind-con-01')$sql$,
  'SY005', null,
  'create_connection rejects a missing kind instead of coercing it'
);

select throws_ok(
  $sql$select api.create_connection(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         '{"kind": null, "memberIds": ["10000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000002"], "rationale": "r"}'::jsonb,
         repeat('1', 64), 'null-kind-con-000001')$sql$,
  'SY005', null,
  'create_connection rejects a null kind instead of coercing it'
);

select is(
  jsonb_array_length(
    api.create_connection(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '{"kind": "connection", "title": "Third wave bridge", "memberIds": ["10000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000003", "10000000-0000-4000-8000-000000000005"]}'::jsonb,
      repeat('c', 64), 'three-member-key-0001'
    ) -> 'memberIds'
  ),
  3,
  'the create RPC returns three ordered member ids'
);

reset role;

select * from finish();
rollback;
