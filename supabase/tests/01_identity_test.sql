-- =============================================================================
-- BE-01 / pgTAP 01 — identity and workspace
-- Run with: npx supabase@3.6.0 test db
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(19);

select has_table('public', 'profiles', 'public.profiles exists');
select has_table('public', 'workspaces', 'public.workspaces exists');
select has_table('private', 'workspace_members', 'private.workspace_members exists');

select fk_ok('public', 'profiles', 'user_id', 'auth', 'users', 'id',
  'profile belongs to an auth user');
select fk_ok('public', 'workspaces', 'owner_id', 'auth', 'users', 'id',
  'workspace belongs to an auth user');
select col_is_pk('private', 'workspace_members',
  ARRAY['workspace_id', 'user_id'], 'membership is keyed by workspace and user');
select col_is_unique('public', 'workspaces', 'owner_id',
  'one private workspace per account');

select is(
  (select count(*)::integer from public.workspaces
    where owner_id = '11111111-1111-4111-8111-111111111111'),
  1,
  'seed account owns exactly one workspace'
);

select is(
  (select count(*)::integer from private.workspace_members
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and role = 'owner'),
  1,
  'seed workspace has exactly one owner'
);

select throws_ok(
  $sql$insert into public.workspaces (owner_id, name)
       values ('11111111-1111-4111-8111-111111111111', 'second workspace')$sql$,
  '23505', null,
  'a second workspace for the same account is rejected'
);

select throws_ok(
  $sql$insert into private.workspace_members (workspace_id, user_id, role)
       values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
               '22222222-2222-4222-8222-222222222222', 'superuser')$sql$,
  '23514', null,
  'an unknown workspace role is rejected'
);

select throws_ok(
  $sql$insert into private.workspace_members (workspace_id, user_id, role)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '22222222-2222-4222-8222-222222222222', 'owner')$sql$,
  '23505', null,
  'a workspace cannot have two owners'
);

select lives_ok(
  $sql$update public.profiles
          set bio = 'synthetic bio'
        where user_id = '11111111-1111-4111-8111-111111111111'$sql$,
  'a profile update is accepted'
);

select is(
  (select version from public.profiles
    where user_id = '11111111-1111-4111-8111-111111111111'),
  2,
  'profile version is bumped by the server trigger'
);

-- Bootstrap transaction: a third synthetic account, provisioned twice.
insert into auth.users (id, aud, role, email)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated',
        'cara@symposium.local');

select is(
  private.provision_account(
    '33333333-3333-4333-8333-333333333333', 'cara',
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'Cara workspace'),
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'::uuid,
  'bootstrap provisions a workspace'
);

select is(
  private.provision_account(
    '33333333-3333-4333-8333-333333333333', 'cara',
    'dddddddd-dddd-4ddd-8ddd-ddddddddddd2', 'Cara second attempt'),
  'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'::uuid,
  'bootstrap is idempotent and returns the original workspace'
);

select is(
  (select count(*)::integer from public.workspaces
    where owner_id = '33333333-3333-4333-8333-333333333333'),
  1,
  'a retried bootstrap never creates a second workspace'
);

select is(
  (select count(*)::integer
     from private.workspace_members m
     join public.profiles p on p.user_id = m.user_id
    where m.user_id = '33333333-3333-4333-8333-333333333333'),
  1,
  'profile, workspace and membership are provisioned together'
);

select throws_ok(
  $sql$select private.provision_account(
         '33333333-3333-4333-8333-333333333333', 'NOT-A-USERNAME',
         null, 'Cara workspace')$sql$,
  'SY005', null,
  'the bootstrap rejects an invalid username'
);

select * from finish();
rollback;
