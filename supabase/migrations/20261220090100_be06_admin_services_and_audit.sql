-- =============================================================================
-- Symposium BE-06 / migration 020 — administration, sponsorship, provider
-- credential and usage-policy services with atomic audit.
-- -----------------------------------------------------------------------------
-- Forward-only migration (001..019 untouched).
--
-- Every function derives/validates administrative authorization inside the
-- database (`private.is_admin` / `private.require_admin_actor`). Non-admin
-- authenticated callers receive SY002 (forbidden). Provider-secret writes are
-- service-role-only and re-verify the explicit verified admin actor passed by
-- the trusted Next server.
-- =============================================================================

begin;

create schema if not exists admin_api;
revoke all on schema admin_api from public, anon;
grant usage on schema admin_api to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 1. Admin context and bounded account listing
-- -----------------------------------------------------------------------------

create or replace function admin_api.get_admin_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  v_actor := private.require_admin_actor();
  return jsonb_build_object('userId', v_actor, 'role', 'admin');
end;
$$;

create or replace function admin_api.list_users(
  p_limit integer default 50,
  p_after_created_at timestamptz default null,
  p_after_user_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_items jsonb;
  v_count integer;
begin
  v_actor := private.require_admin_actor();
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limit must be between 1 and 100'
      using errcode = 'SY006', detail = 'invalid_limit';
  end if;

  select count(*) into v_count
    from (
      select 1
        from public.profiles p
       where p_after_created_at is null
          or date_trunc('milliseconds', p.created_at) > p_after_created_at
          or (date_trunc('milliseconds', p.created_at) = p_after_created_at
              and p.user_id > coalesce(p_after_user_id, '00000000-0000-0000-0000-000000000000'::uuid))
       order by date_trunc('milliseconds', p.created_at) asc, p.user_id asc
       limit p_limit + 1
    ) c;

  select coalesce(jsonb_agg(s.item order by s.sort_created asc, s.user_id asc), '[]'::jsonb)
    into v_items
    from (
      select p.user_id, date_trunc('milliseconds', p.created_at) as sort_created,
        jsonb_build_object(
          'userId', p.user_id,
          'username', p.username,
          'createdAt', private.iso_utc(p.created_at),
          'updatedAt', private.iso_utc(p.updated_at),
          'isAdmin', exists (select 1 from private.admin_roles ar where ar.user_id = p.user_id),
          'activeSponsorships', coalesce((
            select jsonb_agg(g.provider order by g.provider)
              from private.sponsor_grants g
             where g.user_id = p.user_id and g.active
          ), '[]'::jsonb)
        ) as item
      from public.profiles p
      where p_after_created_at is null
         or date_trunc('milliseconds', p.created_at) > p_after_created_at
         or (date_trunc('milliseconds', p.created_at) = p_after_created_at
             and p.user_id > coalesce(p_after_user_id, '00000000-0000-0000-0000-000000000000'::uuid))
      order by date_trunc('milliseconds', p.created_at) asc, p.user_id asc
      limit p_limit
    ) s;

  return jsonb_build_object('items', v_items, 'hasMore', v_count > p_limit);
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Sponsorship grants (grant / update / revoke)
-- -----------------------------------------------------------------------------

create or replace function admin_api.list_sponsor_grants(
  p_limit integer default 50,
  p_after_user_id uuid default null,
  p_after_provider text default null,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_items jsonb;
  v_count integer;
begin
  v_actor := private.require_admin_actor();
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limit must be between 1 and 100'
      using errcode = 'SY006', detail = 'invalid_limit';
  end if;

  select count(*) into v_count
    from (
      select 1
        from private.sponsor_grants g
       where (p_user_id is null or g.user_id = p_user_id)
         and (p_after_user_id is null
              or g.user_id > p_after_user_id
              or (g.user_id = p_after_user_id
                  and g.provider > coalesce(p_after_provider, '')))
       order by g.user_id asc, g.provider asc
       limit p_limit + 1
    ) c;

  select coalesce(jsonb_agg(s.item order by s.user_id asc, s.provider asc), '[]'::jsonb)
    into v_items
    from (
      select g.user_id, g.provider,
        jsonb_build_object(
          'userId', g.user_id,
          'username', p.username,
          'provider', g.provider,
          'active', g.active,
          'dailyUnits', g.daily_units,
          'monthlyUnits', g.monthly_units,
          'concurrencyLimit', g.concurrency_limit,
          'version', g.version,
          'updatedAt', private.iso_utc(g.updated_at)
        ) as item
      from private.sponsor_grants g
      left join public.profiles p on p.user_id = g.user_id
      where (p_user_id is null or g.user_id = p_user_id)
        and (p_after_user_id is null
             or g.user_id > p_after_user_id
             or (g.user_id = p_after_user_id
                 and g.provider > coalesce(p_after_provider, '')))
      order by g.user_id asc, g.provider asc
      limit p_limit
    ) s;

  return jsonb_build_object('items', v_items, 'hasMore', v_count > p_limit);
end;
$$;

create or replace function admin_api.upsert_sponsor_grant(
  p_user_id uuid,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_provider text;
  v_active boolean;
  v_expected_version integer := null;
  v_has_daily boolean;
  v_has_monthly boolean;
  v_has_concurrency boolean;
  v_daily_in integer := null;
  v_monthly_in integer := null;
  v_concurrency_in integer := null;
  v_existing private.sponsor_grants%rowtype;
  v_row private.sponsor_grants%rowtype;
  v_daily integer;
  v_monthly integer;
  v_concurrency integer;
  v_action text;
  v_username text;
begin
  v_actor := private.require_admin_actor();
  if p_user_id is null then
    raise exception 'target user is required' using errcode = 'SY006', detail = 'invalid_user_id';
  end if;
  if not exists (select 1 from public.profiles p where p.user_id = p_user_id) then
    raise exception 'target user not found' using errcode = 'SY003', detail = 'user_not_found';
  end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array[
       'provider', 'active', 'dailyUnits', 'monthlyUnits', 'concurrencyLimit', 'expectedVersion'
     ]) then
    raise exception 'invalid sponsorship input'
      using errcode = 'SY006', detail = 'invalid_sponsor_input';
  end if;
  if jsonb_typeof(p_input->'provider') <> 'string'
     or (p_input->>'provider') not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  if jsonb_typeof(p_input->'active') <> 'boolean' then
    raise exception 'active must be a boolean' using errcode = 'SY005', detail = 'invalid_active';
  end if;
  v_provider := p_input->>'provider';
  v_active := (p_input->>'active')::boolean;

  if p_input ? 'expectedVersion' then
    if jsonb_typeof(p_input->'expectedVersion') <> 'number'
       or (p_input->>'expectedVersion') !~ '^[0-9]{1,9}$'
       or (p_input->>'expectedVersion')::integer < 1 then
      raise exception 'expectedVersion is invalid'
        using errcode = 'SY006', detail = 'invalid_expected_version';
    end if;
    v_expected_version := (p_input->>'expectedVersion')::integer;
  end if;

  v_has_daily := p_input ? 'dailyUnits';
  v_has_monthly := p_input ? 'monthlyUnits';
  v_has_concurrency := p_input ? 'concurrencyLimit';
  if v_has_daily then
    v_daily_in := private.parse_usage_limit(p_input->'dailyUnits', 'daily_units');
  end if;
  if v_has_monthly then
    v_monthly_in := private.parse_usage_limit(p_input->'monthlyUnits', 'monthly_units');
  end if;
  if v_has_concurrency then
    v_concurrency_in := private.parse_usage_limit(p_input->'concurrencyLimit', 'concurrency_limit');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('symposium.sponsor_grant:' || p_user_id::text || ':' || v_provider, 0)
  );

  select * into v_existing
    from private.sponsor_grants g
   where g.user_id = p_user_id and g.provider = v_provider
   for update;

  if v_existing.user_id is not null then
    if v_expected_version is not null and v_existing.version <> v_expected_version then
      raise exception 'sponsorship grant was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;

    v_daily := case when v_has_daily then v_daily_in else v_existing.daily_units end;
    v_monthly := case when v_has_monthly then v_monthly_in else v_existing.monthly_units end;
    v_concurrency := case when v_has_concurrency then v_concurrency_in else v_existing.concurrency_limit end;

    if v_existing.active = v_active
       and v_existing.daily_units is not distinct from v_daily
       and v_existing.monthly_units is not distinct from v_monthly
       and v_existing.concurrency_limit is not distinct from v_concurrency then
      select p.username into v_username from public.profiles p where p.user_id = p_user_id;
      return jsonb_build_object(
        'userId', v_existing.user_id, 'username', v_username, 'provider', v_existing.provider,
        'active', v_existing.active, 'dailyUnits', v_existing.daily_units,
        'monthlyUnits', v_existing.monthly_units, 'concurrencyLimit', v_existing.concurrency_limit,
        'version', v_existing.version, 'updatedAt', private.iso_utc(v_existing.updated_at)
      );
    end if;

    update private.sponsor_grants g
       set active = v_active,
           daily_units = v_daily,
           monthly_units = v_monthly,
           concurrency_limit = v_concurrency,
           version = g.version + 1,
           updated_at = pg_catalog.now(),
           updated_by = v_actor
     where g.user_id = p_user_id and g.provider = v_provider
    returning * into v_row;

    v_action := case
      when v_existing.active and not v_active then 'sponsor.revoked'
      when not v_existing.active and v_active then 'sponsor.granted'
      else 'sponsor.updated'
    end;
  else
    if v_expected_version is not null then
      raise exception 'sponsorship grant was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;

    insert into private.sponsor_grants
      (user_id, provider, active, daily_units, monthly_units, concurrency_limit, updated_by)
    values
      (p_user_id, v_provider, v_active, v_daily_in, v_monthly_in, v_concurrency_in, v_actor)
    returning * into v_row;

    v_action := case when v_active then 'sponsor.granted' else 'sponsor.updated' end;
  end if;

  perform private.record_audit(
    v_actor, v_action, 'sponsor_grant', p_user_id,
    jsonb_build_object(
      'provider', v_row.provider,
      'active', v_row.active,
      'dailyUnits', v_row.daily_units,
      'monthlyUnits', v_row.monthly_units,
      'concurrencyLimit', v_row.concurrency_limit
    )
  );

  select p.username into v_username from public.profiles p where p.user_id = p_user_id;
  return jsonb_build_object(
    'userId', v_row.user_id, 'username', v_username, 'provider', v_row.provider,
    'active', v_row.active, 'dailyUnits', v_row.daily_units,
    'monthlyUnits', v_row.monthly_units, 'concurrencyLimit', v_row.concurrency_limit,
    'version', v_row.version, 'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Admin settings (provider availability policy)
-- -----------------------------------------------------------------------------

create or replace function admin_api.get_admin_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_items jsonb;
begin
  v_actor := private.require_admin_actor();
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', s.key,
      'config', s.config,
      'version', s.version,
      'updatedAt', private.iso_utc(s.updated_at)
    ) order by s.key), '[]'::jsonb)
    into v_items
    from private.admin_settings s;
  return jsonb_build_object('items', v_items);
end;
$$;

create or replace function admin_api.update_admin_settings(
  p_key text,
  p_expected_version integer,
  p_config jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_existing private.admin_settings%rowtype;
  v_row private.admin_settings%rowtype;
begin
  v_actor := private.require_admin_actor();
  if p_key is null or p_key <> 'providers' then
    raise exception 'unsupported setting key' using errcode = 'SY005', detail = 'unsupported_setting';
  end if;
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required'
      using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  if not private.provider_policy_valid(p_config) then
    raise exception 'invalid provider policy' using errcode = 'SY005', detail = 'invalid_settings';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('symposium.admin_setting:' || p_key, 0)
  );

  select * into v_existing from private.admin_settings s where s.key = p_key for update;
  if v_existing.key is null then
    raise exception 'setting not found' using errcode = 'SY003', detail = 'setting_not_found';
  end if;

  if v_existing.version <> p_expected_version then
    raise exception 'setting was modified' using errcode = 'SY004', detail = 'stale_version';
  end if;

  -- Identical replay at the current version is idempotent (no duplicate audit).
  if v_existing.config is not distinct from p_config then
    return jsonb_build_object(
      'key', v_existing.key, 'config', v_existing.config,
      'version', v_existing.version, 'updatedAt', private.iso_utc(v_existing.updated_at)
    );
  end if;

  update private.admin_settings s
     set config = p_config,
         version = s.version + 1,
         updated_by = v_actor,
         updated_at = pg_catalog.now()
   where s.key = p_key
  returning * into v_row;

  perform private.record_audit(
    v_actor, 'admin.settings.updated', 'admin_setting', null,
    jsonb_build_object('key', p_key)
  );

  return jsonb_build_object(
    'key', v_row.key, 'config', v_row.config,
    'version', v_row.version, 'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Provider status and service-role credential writes
-- -----------------------------------------------------------------------------

create or replace function admin_api.list_provider_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_items jsonb;
begin
  v_actor := private.require_admin_actor();
  select coalesce(jsonb_agg(jsonb_build_object(
      'provider', p.provider,
      'enabled', coalesce((s.config->p.provider->>'enabled')::boolean, false),
      'sponsoredEnabled', coalesce((s.config->p.provider->>'sponsoredEnabled')::boolean, false),
      'credentialConfigured', c.provider is not null,
      'maskedSuffix', c.masked_suffix,
      'credentialUpdatedAt', private.iso_utc(c.updated_at),
      'credentialVersion', c.version
    ) order by p.provider), '[]'::jsonb)
    into v_items
    from (values ('exa'), ('groq')) as p(provider)
    left join private.provider_credentials c on c.provider = p.provider
    left join private.admin_settings s on s.key = 'providers';
  return jsonb_build_object('items', v_items);
end;
$$;

create or replace function admin_api.save_provider_credential(
  p_actor_id uuid,
  p_provider text,
  p_ciphertext bytea,
  p_nonce bytea,
  p_auth_tag bytea,
  p_key_version integer,
  p_algorithm text,
  p_masked_suffix text,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_existing private.provider_credentials%rowtype;
  v_row private.provider_credentials%rowtype;
  v_action text;
begin
  v_actor := private.require_admin_id(p_actor_id);
  if p_provider is null or p_provider not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  if p_ciphertext is null or octet_length(p_ciphertext) = 0
     or p_nonce is null or octet_length(p_nonce) <> 12
     or p_auth_tag is null or octet_length(p_auth_tag) <> 16 then
    raise exception 'invalid encrypted credential payload'
      using errcode = 'SY006', detail = 'invalid_credential_payload';
  end if;
  if p_key_version is null or p_key_version < 1
     or p_algorithm is null or p_algorithm <> 'aes-256-gcm' then
    raise exception 'invalid encrypted credential envelope'
      using errcode = 'SY006', detail = 'invalid_credential_envelope';
  end if;
  if p_masked_suffix is null or char_length(p_masked_suffix) > 8
     or p_masked_suffix !~ '^[A-Za-z0-9_-]*$' then
    raise exception 'invalid credential metadata'
      using errcode = 'SY006', detail = 'invalid_masked_suffix';
  end if;
  if p_expected_version is not null and p_expected_version < 1 then
    raise exception 'expectedVersion is invalid'
      using errcode = 'SY006', detail = 'invalid_expected_version';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('symposium.provider_credential:' || p_provider, 0)
  );

  select * into v_existing from private.provider_credentials c where c.provider = p_provider for update;

  if v_existing.provider is not null then
    if p_expected_version is not null and v_existing.version <> p_expected_version then
      raise exception 'provider credential was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;
    update private.provider_credentials c
       set ciphertext = p_ciphertext,
           nonce = p_nonce,
           auth_tag = p_auth_tag,
           key_version = p_key_version,
           algorithm = p_algorithm,
           masked_suffix = p_masked_suffix,
           version = c.version + 1,
           updated_by = v_actor,
           updated_at = pg_catalog.now()
     where c.provider = p_provider
    returning * into v_row;
    v_action := 'provider.credential.replaced';
  else
    if p_expected_version is not null then
      raise exception 'provider credential was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;
    insert into private.provider_credentials
      (provider, ciphertext, nonce, auth_tag, key_version, algorithm, masked_suffix, updated_by)
    values
      (p_provider, p_ciphertext, p_nonce, p_auth_tag, p_key_version, p_algorithm, p_masked_suffix, v_actor)
    returning * into v_row;
    v_action := 'provider.credential.configured';
  end if;

  perform private.record_audit(
    v_actor, v_action, 'provider_credential', null,
    jsonb_build_object('provider', p_provider, 'maskedSuffix', p_masked_suffix)
  );

  return jsonb_build_object(
    'provider', v_row.provider,
    'configured', true,
    'maskedSuffix', v_row.masked_suffix,
    'updatedAt', private.iso_utc(v_row.updated_at),
    'version', v_row.version
  );
end;
$$;

create or replace function admin_api.delete_provider_credential(
  p_actor_id uuid,
  p_provider text,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_existing private.provider_credentials%rowtype;
begin
  v_actor := private.require_admin_id(p_actor_id);
  if p_provider is null or p_provider not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  if p_expected_version is not null and p_expected_version < 1 then
    raise exception 'expectedVersion is invalid'
      using errcode = 'SY006', detail = 'invalid_expected_version';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('symposium.provider_credential:' || p_provider, 0)
  );

  select * into v_existing from private.provider_credentials c where c.provider = p_provider for update;
  if v_existing.provider is null then
    return jsonb_build_object(
      'provider', p_provider, 'configured', false, 'maskedSuffix', null,
      'updatedAt', null, 'version', null
    );
  end if;
  if p_expected_version is not null and v_existing.version <> p_expected_version then
    raise exception 'provider credential was modified' using errcode = 'SY004', detail = 'stale_version';
  end if;

  delete from private.provider_credentials c where c.provider = p_provider;

  perform private.record_audit(
    v_actor, 'provider.credential.revoked', 'provider_credential', null,
    jsonb_build_object('provider', p_provider)
  );

  return jsonb_build_object(
    'provider', p_provider, 'configured', false, 'maskedSuffix', null,
    'updatedAt', null, 'version', null
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Usage-policy administration and safe summaries
-- -----------------------------------------------------------------------------

create or replace function admin_api.list_usage_policies(
  p_limit integer default 50,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_items jsonb;
  v_count integer;
begin
  v_actor := private.require_admin_actor();
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limit must be between 1 and 100'
      using errcode = 'SY006', detail = 'invalid_limit';
  end if;

  select count(*) into v_count
    from (
      select 1 from private.usage_policies u
       where p_after_created_at is null
          or date_trunc('milliseconds', u.created_at) > p_after_created_at
          or (date_trunc('milliseconds', u.created_at) = p_after_created_at
              and u.id > coalesce(p_after_id, '00000000-0000-0000-0000-000000000000'::uuid))
       order by date_trunc('milliseconds', u.created_at) asc, u.id asc
       limit p_limit + 1
    ) c;

  select coalesce(jsonb_agg(s.item order by s.sort_created asc, s.id asc), '[]'::jsonb)
    into v_items
    from (
      select u.id, date_trunc('milliseconds', u.created_at) as sort_created,
        jsonb_build_object(
          'id', u.id,
          'userId', u.user_id,
          'provider', u.provider,
          'dailyUnits', u.daily_units,
          'monthlyUnits', u.monthly_units,
          'concurrencyLimit', u.concurrency_limit,
          'enabled', u.enabled,
          'version', u.version,
          'createdAt', private.iso_utc(u.created_at),
          'updatedAt', private.iso_utc(u.updated_at)
        ) as item
      from private.usage_policies u
      where p_after_created_at is null
         or date_trunc('milliseconds', u.created_at) > p_after_created_at
         or (date_trunc('milliseconds', u.created_at) = p_after_created_at
             and u.id > coalesce(p_after_id, '00000000-0000-0000-0000-000000000000'::uuid))
      order by date_trunc('milliseconds', u.created_at) asc, u.id asc
      limit p_limit
    ) s;

  return jsonb_build_object('items', v_items, 'hasMore', v_count > p_limit);
end;
$$;

create or replace function admin_api.upsert_usage_policy(p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_user_id uuid := null;
  v_provider text := null;
  v_daily integer;
  v_monthly integer;
  v_concurrency integer;
  v_enabled boolean;
  v_expected_version integer := null;
  v_existing private.usage_policies%rowtype;
  v_row private.usage_policies%rowtype;
begin
  v_actor := private.require_admin_actor();
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array[
       'userId', 'provider', 'dailyUnits', 'monthlyUnits', 'concurrencyLimit', 'enabled', 'expectedVersion'
     ]) then
    raise exception 'invalid usage policy input'
      using errcode = 'SY006', detail = 'invalid_usage_policy_input';
  end if;

  if p_input ? 'userId' and jsonb_typeof(p_input->'userId') <> 'null' then
    if jsonb_typeof(p_input->'userId') <> 'string' then
      raise exception 'userId must be a UUID or null'
        using errcode = 'SY006', detail = 'invalid_user_id';
    end if;
    begin
      v_user_id := (p_input->>'userId')::uuid;
    exception when others then
      raise exception 'userId must be a UUID or null'
        using errcode = 'SY006', detail = 'invalid_user_id';
    end;
    if not exists (select 1 from public.profiles p where p.user_id = v_user_id) then
      raise exception 'target user not found' using errcode = 'SY003', detail = 'user_not_found';
    end if;
  end if;

  if p_input ? 'provider' and jsonb_typeof(p_input->'provider') <> 'null' then
    if jsonb_typeof(p_input->'provider') <> 'string'
       or (p_input->>'provider') not in ('exa', 'groq') then
      raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
    end if;
    v_provider := p_input->>'provider';
  end if;

  if not (p_input ? 'dailyUnits') or not (p_input ? 'monthlyUnits')
     or not (p_input ? 'concurrencyLimit') or not (p_input ? 'enabled') then
    raise exception 'usage limit fields are required'
      using errcode = 'SY006', detail = 'missing_usage_limit_fields';
  end if;
  v_daily := private.parse_usage_limit(p_input->'dailyUnits', 'daily_units');
  v_monthly := private.parse_usage_limit(p_input->'monthlyUnits', 'monthly_units');
  v_concurrency := private.parse_usage_limit(p_input->'concurrencyLimit', 'concurrency_limit');
  if v_daily is null or v_monthly is null or v_concurrency is null then
    raise exception 'usage limits must be non-negative integers'
      using errcode = 'SY005', detail = 'invalid_usage_limit';
  end if;
  if jsonb_typeof(p_input->'enabled') <> 'boolean' then
    raise exception 'enabled must be a boolean'
      using errcode = 'SY005', detail = 'invalid_enabled';
  end if;
  v_enabled := (p_input->>'enabled')::boolean;

  if p_input ? 'expectedVersion' then
    if jsonb_typeof(p_input->'expectedVersion') <> 'number'
       or (p_input->>'expectedVersion') !~ '^[0-9]{1,9}$'
       or (p_input->>'expectedVersion')::integer < 1 then
      raise exception 'expectedVersion is invalid'
        using errcode = 'SY006', detail = 'invalid_expected_version';
    end if;
    v_expected_version := (p_input->>'expectedVersion')::integer;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'symposium.usage_policy:' || coalesce(v_user_id::text, 'global')
        || ':' || coalesce(v_provider, 'all'),
      0
    )
  );

  select * into v_existing
    from private.usage_policies u
   where u.user_id is not distinct from v_user_id
     and u.provider is not distinct from v_provider
   for update;

  if v_existing.id is not null then
    if v_expected_version is not null and v_existing.version <> v_expected_version then
      raise exception 'usage policy was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;
    if v_existing.daily_units = v_daily
       and v_existing.monthly_units = v_monthly
       and v_existing.concurrency_limit = v_concurrency
       and v_existing.enabled = v_enabled then
      return jsonb_build_object(
        'id', v_existing.id, 'userId', v_existing.user_id, 'provider', v_existing.provider,
        'dailyUnits', v_existing.daily_units, 'monthlyUnits', v_existing.monthly_units,
        'concurrencyLimit', v_existing.concurrency_limit, 'enabled', v_existing.enabled,
        'version', v_existing.version, 'createdAt', private.iso_utc(v_existing.created_at),
        'updatedAt', private.iso_utc(v_existing.updated_at)
      );
    end if;
    update private.usage_policies u
       set daily_units = v_daily,
           monthly_units = v_monthly,
           concurrency_limit = v_concurrency,
           enabled = v_enabled,
           version = u.version + 1,
           updated_by = v_actor,
           updated_at = pg_catalog.now()
     where u.id = v_existing.id
    returning * into v_row;
  else
    if v_expected_version is not null then
      raise exception 'usage policy was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;
    insert into private.usage_policies
      (user_id, provider, daily_units, monthly_units, concurrency_limit, enabled, updated_by)
    values
      (v_user_id, v_provider, v_daily, v_monthly, v_concurrency, v_enabled, v_actor)
    returning * into v_row;
  end if;

  perform private.record_audit(
    v_actor, 'usage_policy.updated', 'usage_policy', v_row.id,
    jsonb_build_object(
      'userId', v_row.user_id,
      'provider', v_row.provider,
      'dailyUnits', v_row.daily_units,
      'monthlyUnits', v_row.monthly_units,
      'concurrencyLimit', v_row.concurrency_limit,
      'enabled', v_row.enabled
    )
  );

  return jsonb_build_object(
    'id', v_row.id, 'userId', v_row.user_id, 'provider', v_row.provider,
    'dailyUnits', v_row.daily_units, 'monthlyUnits', v_row.monthly_units,
    'concurrencyLimit', v_row.concurrency_limit, 'enabled', v_row.enabled,
    'version', v_row.version, 'createdAt', private.iso_utc(v_row.created_at),
    'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

create or replace function admin_api.get_admin_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  v_actor := private.require_admin_actor();
  return jsonb_build_object(
    'liveUsageAvailable', false,
    'period', 'utc_day',
    'usageRecords', '[]'::jsonb,
    'configuredPolicyCount', (select count(*) from private.usage_policies),
    'activeSponsorGrantCount', (select count(*) from private.sponsor_grants where active),
    'configuredProviderCredentialCount', (select count(*) from private.provider_credentials)
  );
end;
$$;

create or replace function admin_api.get_admin_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  v_actor := private.require_admin_actor();
  return jsonb_build_object(
    'status', 'ok',
    'checkedAt', private.iso_utc(now()),
    'liveAiWorker', 'not_configured',
    'usageAccountingEnabled', false
  );
end;
$$;

-- Internal ciphertext access for the trusted server (sponsored credential
-- resolution/rotation). Admin actor is re-verified; service-role only.
create or replace function admin_api.load_provider_credential_ciphertext(
  p_actor_id uuid,
  p_provider text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row private.provider_credentials%rowtype;
begin
  perform private.require_admin_id(p_actor_id);
  if p_provider is null or p_provider not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  select * into v_row from private.provider_credentials c where c.provider = p_provider;
  if v_row.provider is null then
    return null;
  end if;
  return jsonb_build_object(
    'provider', v_row.provider,
    'ciphertext', v_row.ciphertext,
    'nonce', v_row.nonce,
    'authTag', v_row.auth_tag,
    'keyVersion', v_row.key_version,
    'algorithm', v_row.algorithm,
    'maskedSuffix', v_row.masked_suffix,
    'version', v_row.version,
    'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

create or replace function admin_api.list_provider_credential_ciphertexts(
  p_actor_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
begin
  perform private.require_admin_id(p_actor_id);
  select coalesce(jsonb_agg(jsonb_build_object(
      'provider', c.provider,
      'ciphertext', c.ciphertext,
      'nonce', c.nonce,
      'authTag', c.auth_tag,
      'keyVersion', c.key_version,
      'algorithm', c.algorithm,
      'maskedSuffix', c.masked_suffix,
      'version', c.version,
      'updatedAt', private.iso_utc(c.updated_at)
    ) order by c.provider), '[]'::jsonb)
    into v_items
    from private.provider_credentials c;
  return v_items;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Bounded audit retrieval
-- -----------------------------------------------------------------------------

create or replace function admin_api.list_audit_events(
  p_limit integer default 50,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null,
  p_action text default null,
  p_target_type text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_items jsonb;
  v_count integer;
begin
  v_actor := private.require_admin_actor();
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limit must be between 1 and 100'
      using errcode = 'SY006', detail = 'invalid_limit';
  end if;
  if p_action is not null and char_length(p_action) > 80 then
    raise exception 'invalid action filter' using errcode = 'SY006', detail = 'invalid_action_filter';
  end if;
  if p_target_type is not null and char_length(p_target_type) > 64 then
    raise exception 'invalid target type filter' using errcode = 'SY006', detail = 'invalid_target_filter';
  end if;

  select count(*) into v_count
    from (
      select 1 from private.audit_logs a
       where (p_action is null or a.action = p_action)
         and (p_target_type is null or a.target_type = p_target_type)
         and (p_after_created_at is null
              or date_trunc('milliseconds', a.created_at) < p_after_created_at
              or (date_trunc('milliseconds', a.created_at) = p_after_created_at
                  and a.id < coalesce(p_after_id, 'ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid)))
       order by date_trunc('milliseconds', a.created_at) desc, a.id desc
       limit p_limit + 1
    ) c;

  select coalesce(jsonb_agg(s.item order by s.sort_created desc, s.id desc), '[]'::jsonb)
    into v_items
    from (
      select a.id, date_trunc('milliseconds', a.created_at) as sort_created,
        jsonb_build_object(
          'id', a.id,
          'actorId', a.actor_id,
          'action', a.action,
          'targetType', a.target_type,
          'targetId', a.target_id,
          'metadata', a.redacted_metadata,
          'createdAt', private.iso_utc(a.created_at)
        ) as item
      from private.audit_logs a
      where (p_action is null or a.action = p_action)
        and (p_target_type is null or a.target_type = p_target_type)
        and (p_after_created_at is null
             or date_trunc('milliseconds', a.created_at) < p_after_created_at
             or (date_trunc('milliseconds', a.created_at) = p_after_created_at
                 and a.id < coalesce(p_after_id, 'ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid)))
      order by date_trunc('milliseconds', a.created_at) desc, a.id desc
      limit p_limit
    ) s;

  return jsonb_build_object('items', v_items, 'hasMore', v_count > p_limit);
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Privileges
-- -----------------------------------------------------------------------------

alter default privileges in schema admin_api revoke execute on functions from public;

revoke all on function admin_api.get_admin_context() from public, anon;
revoke all on function admin_api.list_users(integer, timestamptz, uuid) from public, anon;
revoke all on function admin_api.list_sponsor_grants(integer, uuid, text, uuid) from public, anon;
revoke all on function admin_api.upsert_sponsor_grant(uuid, jsonb) from public, anon;
revoke all on function admin_api.get_admin_settings() from public, anon;
revoke all on function admin_api.update_admin_settings(text, integer, jsonb) from public, anon;
revoke all on function admin_api.list_provider_status() from public, anon;
revoke all on function admin_api.list_usage_policies(integer, timestamptz, uuid) from public, anon;
revoke all on function admin_api.upsert_usage_policy(jsonb) from public, anon;
revoke all on function admin_api.get_admin_usage() from public, anon;
revoke all on function admin_api.get_admin_health() from public, anon;
revoke all on function admin_api.list_audit_events(integer, timestamptz, uuid, text, text) from public, anon;

grant execute on function admin_api.get_admin_context() to authenticated, service_role;
grant execute on function admin_api.list_users(integer, timestamptz, uuid) to authenticated, service_role;
grant execute on function admin_api.list_sponsor_grants(integer, uuid, text, uuid) to authenticated, service_role;
grant execute on function admin_api.upsert_sponsor_grant(uuid, jsonb) to authenticated, service_role;
grant execute on function admin_api.get_admin_settings() to authenticated, service_role;
grant execute on function admin_api.update_admin_settings(text, integer, jsonb) to authenticated, service_role;
grant execute on function admin_api.list_provider_status() to authenticated, service_role;
grant execute on function admin_api.list_usage_policies(integer, timestamptz, uuid) to authenticated, service_role;
grant execute on function admin_api.upsert_usage_policy(jsonb) to authenticated, service_role;
grant execute on function admin_api.get_admin_usage() to authenticated, service_role;
grant execute on function admin_api.get_admin_health() to authenticated, service_role;
grant execute on function admin_api.list_audit_events(integer, timestamptz, uuid, text, text) to authenticated, service_role;

-- Provider-secret writes are service_role only with database-side admin
-- re-verification of the verified actor passed by the trusted server.
revoke all on function admin_api.save_provider_credential(uuid, text, bytea, bytea, bytea, integer, text, text, integer)
  from public, anon, authenticated;
revoke all on function admin_api.delete_provider_credential(uuid, text, integer)
  from public, anon, authenticated;
revoke all on function admin_api.load_provider_credential_ciphertext(uuid, text)
  from public, anon, authenticated;
revoke all on function admin_api.list_provider_credential_ciphertexts(uuid)
  from public, anon, authenticated;
grant execute on function admin_api.save_provider_credential(uuid, text, bytea, bytea, bytea, integer, text, text, integer)
  to service_role;
grant execute on function admin_api.delete_provider_credential(uuid, text, integer)
  to service_role;
grant execute on function admin_api.load_provider_credential_ciphertext(uuid, text)
  to service_role;
grant execute on function admin_api.list_provider_credential_ciphertexts(uuid)
  to service_role;

commit;
