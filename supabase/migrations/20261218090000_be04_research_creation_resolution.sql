-- =============================================================================
-- Symposium BE-04 integration / read-only research creation resolution
-- -----------------------------------------------------------------------------
-- Forward-only migration 014 (001..013 untouched). Adds the server-side
-- counterpart of the additive FE-04 creation-recovery contract
-- (`ResearchRepository.resolveCreateEntry` / `KnowledgeServiceApi.
-- resolveResearchCreation`): an authorized, side-effect-free lookup of a
-- workspace + actor scoped `create:research` idempotency key.
--   * `unused`    — no ledger record exists for this (workspace, actor, key);
--                   the key may still be used for a creation.
--   * `created`   — the ledger record exists and its committed research entry is
--                   returned (`entryId` + canonical DTO).
--   * `missing`   — the ledger record exists but the referenced entry no longer
--                   exists; callers must not create a replacement under the key.
-- The function never inserts, updates, deletes or rotates idempotency records.
-- Scope is derived from `auth.uid()` and the caller's workspace membership
-- (`private.require_workspace_member`); another actor's or another workspace's
-- key resolves as `unused` (actor scope) or is rejected (non-member workspace).
-- `private.purge_expired_idempotency` remains the only way a key is released,
-- matching `private.begin_idempotent`. Exposed only through the narrow
-- `research_api` schema; `api` and `private` stay unexposed.
-- =============================================================================

begin;

create or replace function api.resolve_research_creation(
  p_workspace_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_record private.idempotency_records;
  v_row public.research_entries;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then
    raise exception 'invalid idempotency key'
      using errcode = 'SY006', detail = 'invalid_idempotency_key';
  end if;

  select * into v_record
    from private.idempotency_records r
   where r.workspace_id = p_workspace_id
     and r.user_id = v_uid
     and r.operation = 'create:research'
     and r.idempotency_key = p_idempotency_key;

  if not found then
    return pg_catalog.jsonb_build_object('status', 'unused');
  end if;

  select * into v_row
    from public.research_entries e
   where e.workspace_id = p_workspace_id
     and e.id = v_record.result_id;

  if not found then
    return pg_catalog.jsonb_build_object(
      'status', 'missing',
      'entryId', v_record.result_id
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'status', 'created',
    'entryId', v_row.id,
    'entry', private.research_entry_dto(v_row)
  );
end;
$$;

comment on function api.resolve_research_creation(uuid, text) is
  'Read-only, actor-scoped lookup of a create:research idempotency key. Returns unused | created(entryId, entry) | missing(entryId); never mutates the idempotency ledger.';

create or replace function research_api.resolve_research_creation(
  p_workspace_id uuid,
  p_idempotency_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.resolve_research_creation(p_workspace_id, p_idempotency_key);
$$;

comment on function research_api.resolve_research_creation(uuid, text) is
  'Narrow PostgREST wrapper for api.resolve_research_creation (BE-04 creation recovery).';

revoke all on function api.resolve_research_creation(uuid, text) from public;
revoke all on function api.resolve_research_creation(uuid, text) from anon;
grant execute on function api.resolve_research_creation(uuid, text)
  to authenticated, service_role;

revoke all on function research_api.resolve_research_creation(uuid, text) from public;
revoke all on function research_api.resolve_research_creation(uuid, text) from anon;
grant execute on function research_api.resolve_research_creation(uuid, text)
  to authenticated, service_role;

commit;
