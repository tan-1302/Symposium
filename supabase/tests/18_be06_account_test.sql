-- =============================================================================
-- BE-06 / pgTAP 18 — profile settings, derived statistics, personal encrypted
-- credentials, sponsorship eligibility and credential-resolution precedence.
-- =============================================================================
create extension if not exists pgtap;
begin;
select plan(78);

-- Fixture: a third user for non-owner isolation assertions.
reset role;
insert into auth.users (id, aud, role, email)
values ('88888888-8888-4888-8888-888888888881', 'authenticated', 'authenticated', 'be06.account@symposium.local')
on conflict (id) do nothing;
select private.provision_account(
  '88888888-8888-4888-8888-888888888881', 'be06account',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 'BE-06 account workspace'
);

-- 1. Schema, RLS and privilege boundaries -------------------------------------

select has_table('private', 'user_credentials', 'private.user_credentials exists');
select has_table('private', 'provider_credentials', 'private.provider_credentials exists');
select has_table('private', 'admin_roles', 'private.admin_roles exists');
select has_table('private', 'sponsor_grants', 'private.sponsor_grants exists');
select has_table('private', 'admin_settings', 'private.admin_settings exists');
select has_table('private', 'usage_policies', 'private.usage_policies exists');
select has_table('private', 'audit_logs', 'private.audit_logs exists');

select is(
  (select count(*)::integer
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private'
      and c.relname in ('user_credentials', 'provider_credentials', 'admin_roles',
                        'sponsor_grants', 'admin_settings', 'usage_policies', 'audit_logs')
      and c.relrowsecurity),
  7,
  'RLS is enabled on every BE-06 private table'
);

select is(
  (select count(*)::integer
     from unnest(array[
       to_regclass('private.user_credentials'), to_regclass('private.provider_credentials'),
       to_regclass('private.admin_roles'), to_regclass('private.sponsor_grants'),
       to_regclass('private.admin_settings'), to_regclass('private.usage_policies'),
       to_regclass('private.audit_logs')
     ]) as t(rel)
    cross join (values ('anon'), ('authenticated')) as r(role_name)
   where has_table_privilege(r.role_name, t.rel, 'SELECT')
      or has_table_privilege(r.role_name, t.rel, 'INSERT')
      or has_table_privilege(r.role_name, t.rel, 'UPDATE')
      or has_table_privilege(r.role_name, t.rel, 'DELETE')),
  0,
  'browser roles have no table privilege on any BE-06 private table'
);

select is(has_table_privilege('service_role', 'private.user_credentials', 'SELECT'), true,
  'service_role may read credential metadata for trusted server operations');
select is(has_table_privilege('service_role', 'private.audit_logs', 'UPDATE'), false,
  'service_role has no UPDATE privilege on append-only audit logs');
select is(has_schema_privilege('anon', 'account_api', 'USAGE'), false,
  'anon has no usage on account_api');
select is(has_schema_privilege('authenticated', 'account_api', 'USAGE'), true,
  'authenticated has usage on account_api');
select is(has_function_privilege('authenticated',
  'account_api.save_credential(uuid,text,bytea,bytea,bytea,integer,text,text,integer)', 'EXECUTE'), false,
  'authenticated cannot execute service-role-only save_credential');
select is(has_function_privilege('authenticated',
  'account_api.load_credential_ciphertext(uuid,text)', 'EXECUTE'), false,
  'authenticated cannot execute service-role-only ciphertext access');
select is(has_function_privilege('service_role',
  'account_api.save_credential(uuid,text,bytea,bytea,bytea,integer,text,text,integer)', 'EXECUTE'), true,
  'service_role can execute save_credential');
select is(has_column_privilege('authenticated', 'public.profiles', 'preferences', 'UPDATE'), false,
  'direct authenticated updates to profiles.preferences are not granted');
select is(has_column_privilege('authenticated', 'public.profiles', 'bio', 'UPDATE'), true,
  'existing editable profile column grants are preserved');

-- 2. Settings validation, persistence and protected attributes ---------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(account_api.get_settings() -> 'preferences' ->> 'schemaVersion', '1',
  'default stored preferences remain schemaVersion 1');
select is(account_api.get_settings() ->> 'version', '1',
  'seeded profile starts at version 1');

select throws_ok(
  $sql$select account_api.update_settings(1,
    '{"schemaVersion":1,"role":"admin"}'::jsonb)$sql$,
  'SY005', null, 'settings reject unknown/protected attributes such as admin role'
);

select throws_ok(
  $sql$select account_api.update_settings(1,
    '{"schemaVersion":1,"appearance":{"theme":"not-a-theme"}}'::jsonb)$sql$,
  'SY005', null, 'settings reject an invalid appearance theme'
);

select throws_ok(
  $sql$select account_api.update_settings(99,
    '{"schemaVersion":1,"locale":"en"}'::jsonb)$sql$,
  'SY004', null, 'stale expectedVersion is a conflict'
);

select is(account_api.get_settings() ->> 'version', '1',
  'rejected settings updates never bump the profile version');

select is(
  account_api.update_settings(1,
    '{"schemaVersion":1,"appearance":{"theme":"sand"},"locale":"en-GB",
      "generation":{"defaultProviderMode":"byok","language":"en"},
      "notifications":{"productUpdates":true,"researchComplete":false,"weeklyDigest":true}}'::jsonb
  ) ->> 'version',
  '2',
  'valid settings update advances the profile version'
);

select is(account_api.get_settings() -> 'preferences' -> 'appearance' ->> 'theme', 'sand',
  'accepted appearance theme is persisted');

select throws_ok(
  $sql$update public.profiles
       set preferences = '{"schemaVersion":1,"appearance":{"theme":"pearl"}}'::jsonb
     where user_id = '11111111-1111-4111-8111-111111111111'$sql$,
  '42501', null, 'authenticated direct preference writes are refused by privileges'
);

select throws_ok(
  $sql$insert into private.admin_roles (user_id)
       values ('11111111-1111-4111-8111-111111111111')$sql$,
  '42501', null, 'a regular user cannot grant themselves an admin role'
);

select throws_ok(
  $sql$select admin_api.get_admin_context()$sql$,
  'SY002', null, 'a regular user cannot access administrative RPCs'
);

-- 3. Derived statistics (workspace-scoped, visibility-aware) ------------------

select is(
  (account_api.get_profile_statistics() -> 'observations' ->> 'total')::integer, 6,
  'statistics count all observations in the actor workspace');
select is(
  (account_api.get_profile_statistics() -> 'observations' ->> 'formal')::integer, 4,
  'statistics distinguish formal observations');
select is(
  (account_api.get_profile_statistics() -> 'observations' ->> 'self')::integer, 2,
  'statistics distinguish self-observations');
select is(
  (account_api.get_profile_statistics() -> 'connections' ->> 'structured')::integer, 3,
  'statistics count structured connections');
select is(
  (account_api.get_profile_statistics() -> 'connections' ->> 'selfStrings')::integer, 2,
  'statistics count self-strings');
select is(
  (account_api.get_profile_statistics() -> 'researchEntries' ->> 'total')::integer, 1,
  'statistics count personal research entries');
select is(
  (account_api.get_profile_statistics() -> 'sources' ->> 'total')::integer, 4,
  'statistics count workspace sources');
select is(
  account_api.get_profile_statistics() -> 'activity' ->> 'lastActivityAt', null,
  'empty activity reports a null last activity timestamp');

-- Fixture rows to prove archived/lifecycle counts.
reset role;
insert into public.notes (id, workspace_id, created_by, title, content, status)
values ('88888888-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111', 'BE-06 archived note',
  '{"schemaVersion":1,"doc":{"type":"doc","content":[]}}'::jsonb, 'archived');
insert into public.checklists (id, workspace_id, created_by, title)
values ('88888888-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111', 'BE-06 checklist');
insert into public.checklist_items (id, workspace_id, checklist_id, created_by, title, status, completed_at)
values ('88888888-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '88888888-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111',
  'BE-06 completed item', 'done', now());
insert into public.collections (id, workspace_id, created_by, name)
values ('88888888-0000-4000-8000-000000000004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111', 'BE-06 collection');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  (account_api.get_profile_statistics() -> 'notes' ->> 'archived')::integer, 1,
  'statistics separate archived notes from active ones');
select is(
  (account_api.get_profile_statistics() -> 'checklists' ->> 'itemsCompleted')::integer, 1,
  'statistics expose completed checklist items');
select is(
  (account_api.get_profile_statistics() -> 'collections' ->> 'total')::integer, 1,
  'statistics count collections');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  (account_api.get_profile_statistics() -> 'observations' ->> 'total')::integer, 2,
  'second user statistics never include the first workspace observations');
select is(
  (account_api.get_profile_statistics() -> 'connections' ->> 'selfStrings')::integer, 1,
  'second user statistics are scoped to their own workspace');
select is(
  (account_api.get_profile_statistics() -> 'sources' ->> 'total')::integer, 0,
  'second user statistics never reveal first workspace sources');

-- 4. Personal credentials: metadata-only reads, ownership, encryption storage --

reset role;
set local role service_role;
select set_config('be06.cred',
  (account_api.save_credential(
    '11111111-1111-4111-8111-111111111111', 'exa',
    '\xdeadbeefcafebabe'::bytea,
    '\x000102030405060708090a0b'::bytea,
    '\x100102030405060708090a0b0c0d0e0f'::bytea,
    1, 'aes-256-gcm', 'wxyz', null
  ))::text, true);
reset role;

select is(
  (select ciphertext::text from private.user_credentials
    where user_id = '11111111-1111-4111-8111-111111111111' and provider = 'exa'),
  '\xdeadbeefcafebabe',
  'encrypted ciphertext bytes are persisted without transformation');
select is((select count(*)::integer from private.user_credentials
            where user_id = '11111111-1111-4111-8111-111111111111' and provider = 'exa'), 1,
  'one credential row exists for the owner/provider pair');
select ok(
  (select redacted_metadata::text from private.audit_logs
    where action = 'credential.personal.configured' order by created_at desc limit 1)
  not like '%deadbeef%',
  'credential audit metadata never contains ciphertext'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  account_api.list_credentials() -> 0 ->> 'configured', 'true',
  'owner lists configured credential metadata');
select is(
  account_api.list_credentials() -> 0 ->> 'maskedSuffix', 'wxyz',
  'credential metadata exposes only the configured masked suffix');
select ok(
  not (account_api.list_credentials() -> 0 ? 'ciphertext')
  and not (account_api.list_credentials() -> 0 ? 'nonce')
  and not (account_api.list_credentials() -> 0 ? 'authTag'),
  'credential listing never returns ciphertext envelope fields');

select throws_ok(
  $sql$select account_api.load_credential_ciphertext(
    '11111111-1111-4111-8111-111111111111', 'exa')$sql$,
  '42501', null, 'authenticated cannot read raw credential ciphertext');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(jsonb_array_length(account_api.list_credentials()), 0,
  'another user cannot see the owner credential metadata');

set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  account_api.get_credential_availability() -> 0 ->> 'source', 'personal',
  'configured personal credential resolves as personal source');

reset role;
set local role service_role;
select throws_ok(
  $sql$select account_api.save_credential(
    '11111111-1111-4111-8111-111111111111', 'exa',
    '\xdeadbeef'::bytea, '\x000102030405060708090a0b'::bytea,
    '\x100102030405060708090a0b0c0d0e0f'::bytea,
    1, 'aes-256-gcm', 'wxyz', 99)$sql$,
  'SY004', null, 'credential replacement rejects a stale expected version');
select is(
  account_api.save_credential(
    '11111111-1111-4111-8111-111111111111', 'exa',
    '\xdeadbeef'::bytea, '\x000102030405060708090a0b'::bytea,
    '\x100102030405060708090a0b0c0d0e0f'::bytea,
    1, 'aes-256-gcm', 'wxyz', 1
  ) ->> 'configured', 'true',
  'credential replacement succeeds at the current version');
select is((select version from private.user_credentials
            where user_id = '11111111-1111-4111-8111-111111111111' and provider = 'exa'), 2,
  'credential replacement increments the stored version');

-- Cleanup the personal credentials so the resolution matrix starts empty.
select account_api.delete_credential('11111111-1111-4111-8111-111111111111', 'exa', null);
select account_api.delete_credential('11111111-1111-4111-8111-111111111111', 'exa', null);
reset role;
select is((select count(*)::integer from private.user_credentials
            where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'credential removal is idempotent and leaves no credential row');

-- 5. Sponsorship eligibility and resolution precedence -------------------------

-- Make avery an admin only for this transactional test to configure policy.
insert into private.admin_roles (user_id) values ('11111111-1111-4111-8111-111111111111');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  admin_api.update_admin_settings('providers', 1,
    '{"schemaVersion":1,"exa":{"enabled":true,"sponsoredEnabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb
  ) ->> 'version', '2',
  'admin can enable sponsored availability with optimistic versioning');

set local role service_role;
select admin_api.save_provider_credential(
  '11111111-1111-4111-8111-111111111111', 'exa',
  '\xabcdef0123456789'::bytea, '\x0102030405060708090a0b0c'::bytea,
  '\x200102030405060708090a0b0c0d0e0f'::bytea,
  1, 'aes-256-gcm', 'spon', null
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  account_api.get_credential_availability() -> 0 ->> 'reason', 'sponsorship_not_active',
  'without a grant, sponsored availability is not inferred from account existence');
select is(
  account_api.get_sponsorship() ->> 'eligible', 'false',
  'unsponsored user eligibility is false');

set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true,"dailyUnits":3,"monthlyUnits":50,"concurrencyLimit":1}'::jsonb
  ) ->> 'version', '1',
  'admin can grant sponsorship to a specific user');
select is(
  admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true,"dailyUnits":3,"monthlyUnits":50,"concurrencyLimit":1}'::jsonb
  ) ->> 'version', '1',
  'repeated identical sponsorship grants are idempotent');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  account_api.get_sponsorship() ->> 'eligible', 'true',
  'granted active sponsorship is reported as eligible');
select is(
  account_api.get_credential_availability() -> 0 ->> 'source', 'sponsored',
  'sponsored source resolves only when grant, provider flag and credential are present');

reset role;
set local role service_role;
select account_api.save_credential(
  '22222222-2222-4222-8222-222222222222', 'exa',
  '\x0011223344556677'::bytea, '\x0a0b0c0d0e0f101112131415'::bytea,
  '\x300102030405060708090a0b0c0d0e0f'::bytea,
  1, 'aes-256-gcm', 'pers', null
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  account_api.get_credential_availability() -> 0 ->> 'source', 'personal',
  'personal credential takes precedence over active sponsorship');
select is(
  (account_api.get_usage() -> 'limits' -> 0 ->> 'dailyUnits')::integer, 100,
  'usage summary reports configured effective limits');

set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":false}'::jsonb
  ) ->> 'active', 'false',
  'admin can revoke sponsorship');
reset role;
select is(
  (select count(*)::integer from private.audit_logs where action = 'sponsor.revoked'), 1,
  'sponsorship revocation records an audit event');

reset role;
set local role service_role;
select account_api.delete_credential('22222222-2222-4222-8222-222222222222', 'exa', null);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  account_api.get_credential_availability() -> 0 ->> 'reason', 'sponsorship_not_active',
  'relevant revocation removes sponsored availability');

-- Disable provider globally: personal credential must not become available.
reset role;
set local role service_role;
select account_api.save_credential(
  '22222222-2222-4222-8222-222222222222', 'exa',
  '\x8899aabbccddeeff'::bytea, '\x010101010101010101010101'::bytea,
  '\x400102030405060708090a0b0c0d0e0f'::bytea,
  1, 'aes-256-gcm', 'pers', null
);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  admin_api.update_admin_settings('providers', 2,
    '{"schemaVersion":1,"exa":{"enabled":false,"sponsoredEnabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb
  ) ->> 'version', '3',
  'admin can disable a provider globally');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  account_api.get_credential_availability() -> 0 ->> 'reason', 'provider_disabled',
  'disabled provider blocks availability without falling back');

-- Usage policy disable also blocks access.
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  admin_api.update_admin_settings('providers', 3,
    '{"schemaVersion":1,"exa":{"enabled":true,"sponsoredEnabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb
  ) ->> 'version', '4',
  'admin can re-enable the provider');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  account_api.get_credential_availability() -> 0 ->> 'source', 'personal',
  're-enabled provider restores the personal source');

set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  admin_api.upsert_usage_policy(
    '{"userId":"22222222-2222-4222-8222-222222222222","provider":"exa",
      "dailyUnits":5,"monthlyUnits":50,"concurrencyLimit":1,"enabled":false}'::jsonb
  ) ->> 'enabled', 'false',
  'admin can configure a disabled per-user provider usage policy');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  account_api.get_credential_availability() -> 0 ->> 'reason', 'usage_policy_disabled',
  'disabled usage policy blocks credential availability');

-- 6. Negative validation ------------------------------------------------------

set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select throws_ok(
  $sql$select admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true,"dailyUnits":-1}'::jsonb)$sql$,
  'SY005', null, 'negative sponsored usage limits are rejected');
select throws_ok(
  $sql$select admin_api.upsert_usage_policy(
    '{"provider":"exa","dailyUnits":-5,"monthlyUnits":10,"concurrencyLimit":1,"enabled":true}'::jsonb)$sql$,
  'SY005', null, 'negative usage policy limits are rejected');
select throws_ok(
  $sql$select admin_api.upsert_sponsor_grant('99999999-9999-4999-8999-999999999999',
    '{"provider":"exa","active":true}'::jsonb)$sql$,
  'SY003', null, 'sponsorship grants require an existing target account');
select throws_ok(
  $sql$select admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true,"role":"admin"}'::jsonb)$sql$,
  'SY006', null, 'sponsorship input rejects unknown fields');

select * from finish();
rollback;
