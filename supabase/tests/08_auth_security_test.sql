-- =============================================================================
-- BE-02 / pgTAP 08 — authentication context, provisioning recovery and RLS
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(49);

insert into auth.users (id, aud, role, email)
values ('44444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated',
        'skye@symposium.local')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Function and table privilege hardening
-- ---------------------------------------------------------------------------

select ok(
  to_regprocedure('api.get_session_context()') is not null,
  'api.get_session_context() exists'
);

select ok(
  has_function_privilege('authenticated', 'api.get_session_context()', 'EXECUTE'),
  'authenticated may execute the session-context RPC'
);

select is(
  has_function_privilege('anon', 'api.get_session_context()', 'EXECUTE'),
  false,
  'anon may not execute the session-context RPC'
);

select is(
  has_function_privilege(
    'authenticated',
    'private.provision_account(uuid,text,uuid,text)',
    'EXECUTE'
  ),
  false,
  'authenticated cannot execute the provisioning helper directly'
);

select is(
  has_function_privilege('authenticated', 'private.assert_rich_doc(jsonb)', 'EXECUTE'),
  false,
  'private helper functions no longer inherit PUBLIC execute'
);

select is(
  has_function_privilege('authenticated', 'private.is_workspace_member(uuid)', 'EXECUTE'),
  true,
  'the narrow RLS membership helper stays executable by authenticated'
);

select is(
  has_table_privilege('authenticated', 'private.workspace_members', 'SELECT'),
  false,
  'authenticated has no privilege on private.workspace_members'
);

select is(
  has_table_privilege('authenticated', 'private.observation_revisions', 'SELECT'),
  false,
  'authenticated has no privilege on private.observation_revisions'
);

select is(
  has_table_privilege('authenticated', 'private.observation_reveals', 'SELECT'),
  false,
  'authenticated has no privilege on private.observation_reveals'
);

select is(
  has_table_privilege('authenticated', 'private.observation_sources', 'SELECT'),
  false,
  'authenticated has no privilege on private.observation_sources'
);

select is(
  has_table_privilege('authenticated', 'private.sources', 'SELECT'),
  false,
  'authenticated has no privilege on private.sources'
);

select is(
  has_table_privilege('authenticated', 'private.idempotency_records', 'SELECT'),
  false,
  'authenticated has no privilege on private.idempotency_records'
);

select is(
  has_table_privilege('authenticated', 'public.workspaces', 'UPDATE'),
  false,
  'authenticated has no UPDATE grant on workspaces'
);

select is(
  has_table_privilege('authenticated', 'public.observations', 'INSERT'),
  false,
  'authenticated has no INSERT grant on observations'
);

-- ---------------------------------------------------------------------------
-- 2. Authenticated session context (user A)
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  (select array_agg(k order by k)
     from jsonb_object_keys(api.get_session_context()) as k),
  array['avatarPath', 'bio', 'profileCreatedAt', 'profileUpdatedAt',
        'profileVersion', 'role', 'userId', 'username', 'workspaceId',
        'workspaceName'],
  'session context emits exactly the allowlisted safe keys'
);

select is(
  api.get_session_context() ->> 'userId',
  '11111111-1111-4111-8111-111111111111',
  'session context derives the actor from auth.uid()'
);

select is(
  api.get_session_context() ->> 'workspaceId',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'session context resolves the actor private workspace'
);

select is(
  api.get_session_context() ->> 'role',
  'owner',
  'session context returns the stored workspace role'
);

select is(
  api.get_session_context() ->> 'username',
  'avery',
  'session context returns the own profile username'
);

select ok(
  (api.get_session_context() ->> 'profileVersion')::integer > 0,
  'session context returns a positive profile version'
);

select ok(
  not (api.get_session_context() ? 'email')
  and not (api.get_session_context() ? 'password'),
  'session context contains no email or password/auth-secret fields'
);

select ok(
  position('STAGE2_CANARY_DO_NOT_LEAK' in
    api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
                      '10000000-0000-4000-8000-000000000001')::text) = 0
  and position('POST_REVEAL_SOURCE_CANARY' in
    api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
                      '10000000-0000-4000-8000-000000000001')::text) = 0,
  'authenticated locked learning projection carries no Stage 2 canaries'
);

select is(
  private.is_workspace_member('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  true,
  'user A is a member of their own workspace'
);

select is(
  private.is_workspace_member('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  false,
  'user A is not a member of workspace B'
);

select throws_ok(
  $sql$select api.get_learning(
         'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
         'observation',
         '10000000-0000-4000-8000-0000000000b1')$sql$,
  'SY003', null,
  'user A cannot read workspace B learning through the authenticated RPC'
);

reset role;

-- ---------------------------------------------------------------------------
-- 3. Missing subject and anonymous callers are refused
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"role": "authenticated"}';

select throws_ok(
  $sql$select api.get_session_context()$sql$,
  'SY001', null,
  'session context rejects an authenticated role without a verified subject'
);

reset role;
set local role anon;

select throws_ok(
  $sql$select api.get_session_context()$sql$,
  '42501', null,
  'anonymous role cannot execute the session-context RPC'
);

reset role;

-- ---------------------------------------------------------------------------
-- 4. Provisioning, repeated bootstrap and partial-state recovery
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "44444444-4444-4444-8444-444444444444", "role": "authenticated"}';

select is(
  api.get_session_context(),
  null::jsonb,
  'an unprovisioned authenticated account has no session context'
);

select throws_ok(
  $sql$select api.bootstrap_account('Skye', 'Skye workspace')$sql$,
  'SY005', null,
  'bootstrap rejects an invalid username through the authenticated RPC'
);

select set_config(
  'be02.workspace_id',
  api.bootstrap_account('skye', 'Skye workspace')::text,
  true
);

select is(
  api.get_session_context() ->> 'workspaceId',
  current_setting('be02.workspace_id'),
  'session context exposes the provisioned workspace'
);

select is(
  api.get_session_context() ->> 'role',
  'owner',
  'provisioned account receives the owner role'
);

select is(
  api.get_session_context() ->> 'username',
  'skye',
  'provisioned account receives the requested profile username'
);

select is(
  api.bootstrap_account('skye', 'Skye second attempt'),
  current_setting('be02.workspace_id')::uuid,
  'repeated bootstrap returns the original workspace id'
);

select is(
  (select count(*)::integer from public.workspaces
    where owner_id = '44444444-4444-4444-8444-444444444444'),
  1,
  'repeated bootstrap creates no second workspace'
);

reset role;

delete from private.workspace_members
 where workspace_id = current_setting('be02.workspace_id')::uuid
   and user_id = '44444444-4444-4444-8444-444444444444';

select is(
  (select count(*)::integer from private.workspace_members
    where workspace_id = current_setting('be02.workspace_id')::uuid),
  0,
  'partial provisioning fixture has no owner membership'
);

set local role authenticated;

select is(
  api.bootstrap_account('skye', 'Skye workspace'),
  current_setting('be02.workspace_id')::uuid,
  'bootstrap repairs a missing owner membership'
);

reset role;

select is(
  (select count(*)::integer from private.workspace_members
    where workspace_id = current_setting('be02.workspace_id')::uuid
      and user_id = '44444444-4444-4444-8444-444444444444'
      and role = 'owner'),
  1,
  'repaired owner membership exists exactly once'
);

delete from public.profiles
 where user_id = '44444444-4444-4444-8444-444444444444';

select is(
  (select count(*)::integer from public.profiles
    where user_id = '44444444-4444-4444-8444-444444444444'),
  0,
  'partial provisioning fixture has no profile row'
);

set local role authenticated;

select is(
  api.bootstrap_account('skye', 'Skye workspace'),
  current_setting('be02.workspace_id')::uuid,
  'bootstrap restores a missing profile'
);

select is(
  api.get_session_context() ->> 'username',
  'skye',
  'restored profile is visible in session context'
);

reset role;

select is(
  (select count(*)::integer from public.profiles
    where user_id = '44444444-4444-4444-8444-444444444444'),
  1,
  'restored profile exists exactly once'
);

-- ---------------------------------------------------------------------------
-- 5. Workspace identity immutability
-- ---------------------------------------------------------------------------

select throws_ok(
  $sql$update public.workspaces
          set owner_id = '22222222-2222-4222-8222-222222222222'
        where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$sql$,
  'SY002', null,
  'workspace owner_id cannot be reassigned'
);

select lives_ok(
  $sql$update public.workspaces
          set name = 'Avery renamed workspace'
        where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$sql$,
  'non-identity workspace updates remain allowed'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select throws_ok(
  $sql$update public.workspaces
          set owner_id = '22222222-2222-4222-8222-222222222222'
        where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$sql$,
  '42501', null,
  'browser role cannot reassign workspace ownership directly'
);

reset role;

-- ---------------------------------------------------------------------------
-- 6. Stricter graph-layout RLS and cross-user context
-- ---------------------------------------------------------------------------

insert into public.graph_layouts (id, workspace_id, user_id, view_key)
values ('99999999-9999-4999-8999-999999999991',
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        '11111111-1111-4111-8111-111111111111', 'canvas');

insert into public.graph_layout_positions
  (workspace_id, layout_id, observation_id, x, y)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        '99999999-9999-4999-8999-999999999991',
        '10000000-0000-4000-8000-0000000000b1', 1, 1);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  (select count(*)::integer from public.graph_layouts
    where id = '99999999-9999-4999-8999-999999999991'),
  0,
  'membership RLS hides a cross-workspace layout even when user_id matches'
);

select is(
  (select count(*)::integer from public.graph_layout_positions
    where layout_id = '99999999-9999-4999-8999-999999999991'),
  0,
  'membership RLS hides positions of a cross-workspace layout'
);

select is(
  (select count(*)::integer from public.graph_layouts
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  1,
  'the actor own layout remains visible'
);

reset role;

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  api.get_session_context() ->> 'workspaceId',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'user B session context resolves workspace B'
);

select throws_ok(
  $sql$select api.get_learning(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         'observation',
         '10000000-0000-4000-8000-000000000001')$sql$,
  'SY003', null,
  'user B cannot read workspace A learning through the authenticated RPC'
);

reset role;

select * from finish();
rollback;


