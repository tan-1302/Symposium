-- =============================================================================
-- BE-06 / pgTAP 19 — administrator authorization, provider credential secrets,
-- sponsor/usage-policy administration, bounded lists and append-only audit.
-- =============================================================================
create extension if not exists pgtap;
begin;
select plan(78);

-- Fixture: dedicated administrator plus existing non-admin seed users.
reset role;
insert into auth.users (id, aud, role, email)
values ('99999999-9999-4999-8999-999999999991', 'authenticated', 'authenticated', 'be06.admin@symposium.local')
on conflict (id) do nothing;
select private.provision_account(
  '99999999-9999-4999-8999-999999999991', 'be06admin',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'BE-06 admin workspace'
);
insert into private.admin_roles (user_id, role)
values ('99999999-9999-4999-8999-999999999991', 'admin')
on conflict (user_id) do nothing;

-- 1. Administrative privilege boundaries --------------------------------------

select is(has_schema_privilege('anon', 'admin_api', 'USAGE'), false,
  'anon has no usage on admin_api');
select is(has_schema_privilege('authenticated', 'admin_api', 'USAGE'), true,
  'authenticated has usage on admin_api but every function checks admin');
select is(has_function_privilege('authenticated',
  'admin_api.save_provider_credential(uuid,text,bytea,bytea,bytea,integer,text,text,integer)', 'EXECUTE'), false,
  'authenticated cannot execute provider credential encryption write');
select is(has_function_privilege('service_role',
  'admin_api.save_provider_credential(uuid,text,bytea,bytea,bytea,integer,text,text,integer)', 'EXECUTE'), true,
  'service_role can execute provider credential write after admin re-verification');
select is(has_function_privilege('authenticated',
  'admin_api.load_provider_credential_ciphertext(uuid,text)', 'EXECUTE'), false,
  'authenticated cannot read provider credential ciphertext');
select is(has_function_privilege('anon', 'admin_api.get_admin_context()', 'EXECUTE'), false,
  'anon cannot execute administrative RPCs');

-- 2. Non-admin callers are uniformly refused (even with valid input) ----------

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select throws_ok($sql$select admin_api.get_admin_context()$sql$, 'SY002', null,
  'non-admin cannot resolve an admin context');
select throws_ok($sql$select admin_api.list_users(50, null, null)$sql$, 'SY002', null,
  'non-admin cannot list accounts');
select throws_ok($sql$select admin_api.list_sponsor_grants(50, null, null, null)$sql$, 'SY002', null,
  'non-admin cannot list sponsorship grants');
select throws_ok(
  $sql$select admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true}'::jsonb)$sql$, 'SY002', null,
  'non-admin cannot grant sponsorship');
select throws_ok($sql$select admin_api.get_admin_settings()$sql$, 'SY002', null,
  'non-admin cannot read administrative settings');
select throws_ok(
  $sql$select admin_api.update_admin_settings('providers', 1,
    '{"schemaVersion":1,"exa":{"enabled":true,"sponsoredEnabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb)$sql$,
  'SY002', null, 'non-admin cannot change provider policy');
select throws_ok($sql$select admin_api.list_provider_status()$sql$, 'SY002', null,
  'non-admin cannot inspect provider credential status');
select throws_ok($sql$select admin_api.list_usage_policies(50, null, null)$sql$, 'SY002', null,
  'non-admin cannot list usage policies');
select throws_ok(
  $sql$select admin_api.upsert_usage_policy(
    '{"provider":"exa","dailyUnits":10,"monthlyUnits":100,"concurrencyLimit":1,"enabled":true}'::jsonb)$sql$,
  'SY002', null, 'non-admin cannot change usage policies');
select throws_ok($sql$select admin_api.get_admin_usage()$sql$, 'SY002', null,
  'non-admin cannot read administrative usage summary');
select throws_ok($sql$select admin_api.get_admin_health()$sql$, 'SY002', null,
  'non-admin cannot read system health');
select throws_ok($sql$select admin_api.list_audit_events(50, null, null, null, null)$sql$,
  'SY002', null, 'non-admin cannot read audit events');

reset role;
select is(
  (select count(*)::integer from private.admin_roles
    where user_id = '11111111-1111-4111-8111-111111111111'),
  0, 'workspace ownership never grants an admin role');

-- 3. Administrator context, bounded account listing and settings ---------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "99999999-9999-4999-8999-999999999991", "role": "authenticated"}';

select is(admin_api.get_admin_context() ->> 'role', 'admin',
  'admin context resolves only for an explicit admin role');
select is(admin_api.get_admin_context() ->> 'userId',
  '99999999-9999-4999-8999-999999999991',
  'admin context actor comes from the verified session');
select is(jsonb_array_length(admin_api.list_users(1, null, null) -> 'items'), 1,
  'bounded user listing honors the requested limit');
select is(admin_api.list_users(1, null, null) ->> 'hasMore', 'true',
  'bounded user listing reports subsequent pages');
select is(
  (admin_api.list_users(1, null, null) -> 'items' -> 0) ? 'createdAt', true,
  'user summary carries pagination and safe profile fields');
select is(
  (admin_api.list_users(1, null, null) -> 'items' -> 0) ? 'email', false,
  'admin user summaries do not expose auth email addresses');

-- Fetch the next page using the first page's cursor components.
select set_config('be06.next_created',
  (admin_api.list_users(1, null, null) -> 'items' -> 0 ->> 'createdAt'), true);
select set_config('be06.next_user',
  (admin_api.list_users(1, null, null) -> 'items' -> 0 ->> 'userId'), true);

select is(
  jsonb_array_length(admin_api.list_users(1,
    current_setting('be06.next_created')::timestamptz,
    current_setting('be06.next_user')::uuid) -> 'items'),
  1,
  'admin user cursor returns the next bounded page');
select ok(
  admin_api.list_users(1,
    current_setting('be06.next_created')::timestamptz,
    current_setting('be06.next_user')::uuid) -> 'items' -> 0 ->> 'userId'
  <> current_setting('be06.next_user'),
  'admin user cursor never repeats the previous page row');

select throws_ok($sql$select admin_api.list_users(0, null, null)$sql$, 'SY006', null,
  'admin listing rejects a zero page limit');
select throws_ok($sql$select admin_api.list_users(101, null, null)$sql$, 'SY006', null,
  'admin listing rejects an over-maximum page limit');

select is(admin_api.get_admin_settings() -> 'items' -> 0 -> 'config' -> 'exa' ->> 'enabled', 'true',
  'default provider policy is readable by admins');
select throws_ok(
  $sql$select admin_api.update_admin_settings('providers', 1,
    '{"schemaVersion":1,"exa":{"enabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb)$sql$,
  'SY005', null, 'malformed provider policy is rejected');
select throws_ok(
  $sql$select admin_api.update_admin_settings('unknown-key', 1,
    '{"schemaVersion":1}'::jsonb)$sql$,
  'SY005', null, 'unknown administrative setting keys are rejected');
select throws_ok(
  $sql$select admin_api.update_admin_settings('providers', 99,
    '{"schemaVersion":1,"exa":{"enabled":true,"sponsoredEnabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb)$sql$,
  'SY004', null, 'stale administrative settings version is a conflict');
select is(
  admin_api.update_admin_settings('providers', 1,
    '{"schemaVersion":1,"exa":{"enabled":true,"sponsoredEnabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb
  ) ->> 'version', '2',
  'admin can update provider policy at the current version');
select is(
  admin_api.update_admin_settings('providers', 2,
    '{"schemaVersion":1,"exa":{"enabled":true,"sponsoredEnabled":true},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb
  ) ->> 'version', '2',
  'identical administrative settings replay is idempotent');
reset role;
select is(
  (select count(*)::integer from private.audit_logs where action = 'admin.settings.updated'), 1,
  'idempotent settings replay does not duplicate audit events');

-- 4. Sponsored provider credentials (service role + admin re-verification) ----

reset role;
set local role service_role;
select throws_ok(
  $sql$select admin_api.save_provider_credential(
    '11111111-1111-4111-8111-111111111111', 'exa',
    '\xabcdef0123456789'::bytea, '\x0102030405060708090a0b0c'::bytea,
    '\x200102030405060708090a0b0c0d0e0f'::bytea,
    1, 'aes-256-gcm', 'spon', null)$sql$,
  'SY002', null, 'provider credential write refuses a non-admin actor id passed by a caller');
select set_config('be06.provider_save', (admin_api.save_provider_credential(
  '99999999-9999-4999-8999-999999999991', 'exa',
  '\xabcdef0123456789'::bytea, '\x0102030405060708090a0b0c'::bytea,
  '\x200102030405060708090a0b0c0d0e0f'::bytea,
  1, 'aes-256-gcm', 'spon', null
))::text, true);
reset role;

select is(current_setting('be06.provider_save')::jsonb ->> 'configured', 'true',
  'service_role stores a sponsored provider credential for a verified admin actor');
select is(current_setting('be06.provider_save')::jsonb ->> 'maskedSuffix', 'spon',
  'provider credential write returns metadata only');
select is(
  (current_setting('be06.provider_save')::jsonb - 'provider' - 'configured'
    - 'maskedSuffix' - 'updatedAt' - 'version') = '{}'::jsonb,
  true, 'provider credential response has no ciphertext or key fields');
select is(
  (select ciphertext::text from private.provider_credentials where provider = 'exa'),
  '\xabcdef0123456789',
  'provider credential ciphertext is stored in the private table');

set local role service_role;
select throws_ok(
  $sql$select admin_api.save_provider_credential(
    '99999999-9999-4999-8999-999999999991', 'exa',
    '\xabcdef0123456789'::bytea, '\x0102030405060708090a0b0c'::bytea,
    '\x200102030405060708090a0b0c0d0e0f'::bytea,
    1, 'aes-256-gcm', 'spon', 99)$sql$,
  'SY004', null, 'provider credential replacement rejects a stale expected version');
select is(
  admin_api.save_provider_credential(
    '99999999-9999-4999-8999-999999999991', 'exa',
    '\x0011223344556677'::bytea, '\x0102030405060708090a0b0c'::bytea,
    '\x200102030405060708090a0b0c0d0e0f'::bytea,
    1, 'aes-256-gcm', 'spon', 1
  ) ->> 'version', '2',
  'current-version provider credential replacement succeeds');
select throws_ok(
  $sql$select admin_api.delete_provider_credential(
    '11111111-1111-4111-8111-111111111111', 'exa', null)$sql$,
  'SY002', null, 'provider credential revocation refuses a non-admin actor');
reset role;

select is(
  (select ciphertext::text from private.provider_credentials where provider = 'exa'),
  '\x0011223344556677',
  'provider credential replacement overwrites stored ciphertext');

set local role authenticated;
set local request.jwt.claims = '{"sub": "99999999-9999-4999-8999-999999999991", "role": "authenticated"}';
select is(
  admin_api.list_provider_status() -> 'items' -> 0 ->> 'credentialConfigured', 'true',
  'admin provider status reports configured state');
select is(
  admin_api.list_provider_status() -> 'items' -> 0 ->> 'maskedSuffix', 'spon',
  'admin provider status returns only masked metadata');
select ok(
  not (admin_api.list_provider_status() -> 'items' -> 0 ? 'ciphertext'),
  'admin provider status never returns ciphertext');
select throws_ok(
  $sql$select * from private.provider_credentials$sql$,
  '42501', null, 'admin still has no direct table privilege on provider secrets');

reset role;
set local role service_role;
select is(
  admin_api.load_provider_credential_ciphertext(
    '99999999-9999-4999-8999-999999999991', 'exa') ->> 'algorithm', 'aes-256-gcm',
  'trusted server can load the stored provider envelope for decryption');
select is(
  admin_api.delete_provider_credential('99999999-9999-4999-8999-999999999991', 'exa', 2) ->> 'configured',
  'false', 'admin credential revocation removes the credential');
select is(
  admin_api.delete_provider_credential('99999999-9999-4999-8999-999999999991', 'exa', null) ->> 'configured',
  'false', 'provider credential revocation is idempotent');
reset role;
select is((select count(*)::integer from private.provider_credentials), 0,
  'revoked provider credential leaves no stored secret');
select is(
  (select count(*)::integer from private.audit_logs
    where action = 'provider.credential.revoked'), 1,
  'provider credential revocation records an audit event');

-- 5. Sponsorship list/pagination and grants ------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "99999999-9999-4999-8999-999999999991", "role": "authenticated"}';
select is(
  admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true,"dailyUnits":3,"monthlyUnits":50,"concurrencyLimit":1}'::jsonb
  ) ->> 'username', 'rowan',
  'sponsorship grant responds with the target username');
select is(
  jsonb_array_length(admin_api.list_sponsor_grants(50, null, null, null) -> 'items'), 1,
  'bounded sponsor listing returns the active grant');
select is(
  admin_api.list_sponsor_grants(50, null, null, null) -> 'items' -> 0 ->> 'dailyUnits', '3',
  'sponsor listing exposes approved limits');
select throws_ok(
  $sql$select admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true,"expectedVersion":99}'::jsonb)$sql$,
  'SY004', null, 'stale sponsorship expectedVersion is a conflict');
select throws_ok(
  $sql$select admin_api.upsert_sponsor_grant('22222222-2222-4222-8222-222222222222',
    '{"provider":"exa","active":true,"dailyUnits":1.5}'::jsonb)$sql$,
  'SY005', null, 'fractional sponsored limit is rejected');
reset role;
select is(
  (select count(*)::integer from private.sponsor_grants
    where user_id = '22222222-2222-4222-8222-222222222222' and provider = 'exa'), 1,
  'repeated sponsorship updates keep exactly one effective row');

-- 6. Usage-policy administration and safe summaries ----------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "99999999-9999-4999-8999-999999999991", "role": "authenticated"}';
select is(
  admin_api.upsert_usage_policy(
    '{"provider":"exa","dailyUnits":10,"monthlyUnits":100,"concurrencyLimit":1,"enabled":true}'::jsonb
  ) ->> 'version', '1',
  'admin can create a provider-specific usage policy');
select is(
  admin_api.upsert_usage_policy(
    '{"provider":"exa","dailyUnits":10,"monthlyUnits":100,"concurrencyLimit":1,"enabled":true}'::jsonb
  ) ->> 'version', '1',
  'identical usage-policy replay is idempotent');
select throws_ok(
  $sql$select admin_api.upsert_usage_policy(
    '{"provider":"exa","dailyUnits":11,"monthlyUnits":100,"concurrencyLimit":1,"enabled":true,"expectedVersion":99}'::jsonb)$sql$,
  'SY004', null, 'stale usage-policy version is a conflict');
select is(
  admin_api.upsert_usage_policy(
    '{"provider":"exa","dailyUnits":11,"monthlyUnits":100,"concurrencyLimit":1,"enabled":true,"expectedVersion":1}'::jsonb
  ) ->> 'version', '2',
  'usage policy updates at the current version');
select ok(
  jsonb_array_length(admin_api.list_usage_policies(50, null, null) -> 'items') >= 1,
  'admin can list usage policies');
select is(admin_api.get_admin_usage() ->> 'liveUsageAvailable', 'false',
  'admin usage summary never fabricates live usage');
select is(jsonb_array_length(admin_api.get_admin_usage() -> 'usageRecords'), 0,
  'admin usage records remain an accurate empty list until AI accounting exists');
select is(admin_api.get_admin_health() ->> 'status', 'ok',
  'admin health reports safe operational status');
select is(admin_api.get_admin_health() ->> 'liveAiWorker', 'not_configured',
  'admin health reports the honest AI worker state');

-- 7. Audit append-only, redaction, bounded retrieval ---------------------------

reset role;
select throws_ok(
  $sql$update private.audit_logs set action = 'tampered'$sql$,
  'SY002', null, 'audit logs are append-only and reject updates');
select throws_ok(
  $sql$delete from private.audit_logs$sql$,
  'SY002', null, 'audit logs are append-only and reject deletes');
select ok(
  not exists (
    select 1 from private.audit_logs
     where redacted_metadata::text ~* '(ciphertext|auth_tag|nonce|apiKey|deadbeef|abcdef0123456789)'
  ),
  'audit metadata never stores ciphertext, nonce, tags or plaintext key canaries'
);
select ok(
  not exists (
    select 1 from private.audit_logs
     where action in ('credential.personal.configured', 'credential.personal.replaced',
                      'provider.credential.configured', 'provider.credential.replaced')
       and (redacted_metadata ? 'ciphertext' or redacted_metadata ? 'nonce'
            or redacted_metadata ? 'authTag' or redacted_metadata ? 'apiKey')
  ),
  'credential audit events only carry safe provider/masked metadata'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "99999999-9999-4999-8999-999999999991", "role": "authenticated"}';
select is(jsonb_array_length(admin_api.list_audit_events(1, null, null, null, null) -> 'items'), 1,
  'audit retrieval is bounded');
select is(admin_api.list_audit_events(1, null, null, null, null) ->> 'hasMore', 'true',
  'audit retrieval reports subsequent pages');
select is(
  jsonb_array_length(admin_api.list_audit_events(50, null, null, 'sponsor.granted', null) -> 'items'),
  1,
  'audit retrieval can filter by action');
select throws_ok(
  $sql$select admin_api.list_audit_events(500, null, null, null, null)$sql$,
  'SY006', null, 'audit retrieval rejects unbounded limits');
select is(
  (admin_api.list_audit_events(50, null, null, null, null) -> 'items' -> 0) ? 'metadata', true,
  'audit event projection exposes redacted metadata');

select * from finish();
rollback;
