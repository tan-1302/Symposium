-- =============================================================================
-- BE-05-R1 / pgTAP 17 — attachment validation trust boundary, creator-scoped
-- attachment reads, research-entry parent cleanup and archived checklist
-- item-mutation rejection (migration 018).
-- =============================================================================
create extension if not exists pgtap;
begin;
select plan(30);

reset role;
insert into auth.users (id, aud, role, email)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'be05.r1@symposium.local')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'member')
on conflict do nothing;

-- 1. Trust-boundary privileges ------------------------------------------------

select is(to_regprocedure('workspace_api.finalize_attachment(uuid,bigint,boolean,text)'),
  null::regprocedure, 'the legacy browser-callable finalization signature is removed');
select is(to_regprocedure('workspace_api.complete_attachment_cleanup(uuid,boolean,text)'),
  null::regprocedure, 'the legacy browser-callable cleanup completion signature is removed');
select is(has_function_privilege('authenticated', 'workspace_api.finalize_attachment(uuid,uuid,bigint,boolean,text)', 'EXECUTE'),
  false, 'authenticated cannot execute finalize_attachment');
select is(has_function_privilege('anon', 'workspace_api.finalize_attachment(uuid,uuid,bigint,boolean,text)', 'EXECUTE'),
  false, 'anon cannot execute finalize_attachment');
select is(has_function_privilege('service_role', 'workspace_api.finalize_attachment(uuid,uuid,bigint,boolean,text)', 'EXECUTE'),
  true, 'service_role can execute finalize_attachment');
select is(has_function_privilege('authenticated', 'workspace_api.complete_attachment_cleanup(uuid,uuid,boolean,text)', 'EXECUTE'),
  false, 'authenticated cannot execute complete_attachment_cleanup');
select is(has_function_privilege('anon', 'workspace_api.complete_attachment_cleanup(uuid,uuid,boolean,text)', 'EXECUTE'),
  false, 'anon cannot execute complete_attachment_cleanup');
select is(has_function_privilege('service_role', 'workspace_api.complete_attachment_cleanup(uuid,uuid,boolean,text)', 'EXECUTE'),
  true, 'service_role can execute complete_attachment_cleanup');

-- 2. Fabricated verification values are refused --------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select set_config('r1.obs', '{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}'::jsonb::text, true);
select set_config('r1.a1', (workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  current_setting('r1.obs')::jsonb,
  '{"filename":"owner.png","mime":"image/png","bytes":68}'::jsonb) -> 'attachment' ->> 'id')::text, true);

select throws_ok(
  format($sql$select workspace_api.finalize_attachment(%L::uuid, %L::uuid, 68, true, null)$sql$,
    current_setting('r1.a1'), '11111111-1111-4111-8111-111111111111'),
  '42501', null, 'a direct authenticated finalization is refused despite fabricated verification values');
select is(workspace_api.prepare_attachment_finalize(current_setting('r1.a1')::uuid) -> 'attachment' ->> 'state',
  'pending', 'the attachment stays pending after the refused direct call');

set local role service_role;
select is(workspace_api.finalize_attachment(current_setting('r1.a1')::uuid,
    '11111111-1111-4111-8111-111111111111'::uuid, 68, true, null) ->> 'state',
  'ready', 'service_role finalizes with the verified owner actor');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated"}';
select set_config('r1.m1', (workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  current_setting('r1.obs')::jsonb,
  '{"filename":"member.png","mime":"image/png","bytes":68}'::jsonb) -> 'attachment' ->> 'id')::text, true);
set local role service_role;
select throws_ok(
  format($sql$select workspace_api.finalize_attachment(%L::uuid, %L::uuid, 68, true, null)$sql$,
    current_setting('r1.m1'), '11111111-1111-4111-8111-111111111111'),
  'SY003', null, 'finalization refuses an actor that does not own the intent');
select is(workspace_api.finalize_attachment(current_setting('r1.m1')::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid, 68, true, null) ->> 'state',
  'ready', 'service_role finalizes the member intent with the verified member actor');
reset role;

-- 3. Creator-scoped attachment reads and listings ------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select is(
  (select string_agg(x ->> 'id', ',')
     from jsonb_array_elements(workspace_api.list_attachments(current_setting('r1.obs')::jsonb)) x),
  current_setting('r1.a1'), 'the owner listing contains only the attachment the owner created');
select is(workspace_api.get_attachment_content(current_setting('r1.a1')::uuid) ->> 'bucket', 'attachments',
  'the owner reads their own ready attachment content ticket');
select throws_ok(format($sql$select workspace_api.get_attachment_content(%L::uuid)$sql$, current_setting('r1.m1')),
  'SY003', null, 'the owner cannot read another member attachment content');

set local request.jwt.claims = '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated"}';
select is(
  (select string_agg(x ->> 'id', ',')
     from jsonb_array_elements(workspace_api.list_attachments(current_setting('r1.obs')::jsonb)) x),
  current_setting('r1.m1'), 'the member listing contains only the attachment the member created');
select throws_ok(format($sql$select workspace_api.get_attachment_content(%L::uuid)$sql$, current_setting('r1.a1')),
  'SY003', null, 'a workspace member cannot read another member attachment content');

-- 4. Research-entry parent deletion enqueues durable cleanup -------------------

reset role;
insert into public.research_entries (id, workspace_id, created_by, observation_id, type, title, content)
values ('77000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111', '10000000-0000-4000-8000-000000000001', 'hypothesis',
  'BE-05-R1 parent cleanup',
  '{"schemaVersion":1,"doc":{"type":"doc","content":[]}}'::jsonb);

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select set_config('r1.res', (workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"type":"research_entry","id":"77000000-0000-4000-8000-000000000001"}'::jsonb,
  '{"filename":"research.png","mime":"image/png","bytes":68}'::jsonb) -> 'attachment' ->> 'id')::text, true);
set local role service_role;
select is(workspace_api.finalize_attachment(current_setting('r1.res')::uuid,
    '11111111-1111-4111-8111-111111111111'::uuid, 68, true, null) ->> 'state',
  'ready', 'a research-entry attachment finalizes while its parent exists');
reset role;

delete from public.research_entries where id = '77000000-0000-4000-8000-000000000001';

select is((select upload_state from private.attachments where id = current_setting('r1.res')::uuid),
  'deleting', 'deleting a research entry tombstones its attachments');
select is(
  (select count(*)::int from private.attachment_cleanup c
    where c.attachment_id = current_setting('r1.res')::uuid
      and c.reason = 'parent_deleted' and c.state = 'pending'),
  1, 'deleting a research entry enqueues durable parent_deleted cleanup');
select set_config('r1.resclean', (select c.id::text from private.attachment_cleanup c
    where c.attachment_id = current_setting('r1.res')::uuid), true);

set local role service_role;
select throws_ok(
  format($sql$select workspace_api.complete_attachment_cleanup(%L::uuid, %L::uuid, true, null)$sql$,
    current_setting('r1.resclean'), '99999999-9999-4999-8999-999999999999'),
  'SY003', null, 'cleanup completion refuses an actor that is not a workspace member');
select is(workspace_api.complete_attachment_cleanup(current_setting('r1.resclean')::uuid,
    '11111111-1111-4111-8111-111111111111'::uuid, true, null) ->> 'state',
  'complete', 'service_role completes parent_deleted cleanup with the verified member actor');
reset role;
select is((select count(*)::int from private.attachments where id = current_setting('r1.res')::uuid),
  0, 'completed parent cleanup deletes attachment metadata');

-- 5. Archived checklists reject item mutations ---------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select set_config('r1.list', (workspace_api.create_checklist('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"title":"BE-05-R1 checklist"}'::jsonb, repeat('7', 64), 'be05-r1-checklist-1') ->> 'id'), true);
select set_config('r1.item', (workspace_api.create_checklist_item(current_setting('r1.list')::uuid,
  '{"title":"Item one"}'::jsonb, repeat('8', 64), 'be05-r1-item-1') ->> 'id'), true);
select is(workspace_api.archive_checklist(current_setting('r1.list')::uuid, 1) ->> 'version', '2',
  'checklist archival bumps the checklist version');

select throws_ok(format($sql$select workspace_api.update_checklist_item(%L::uuid, 1,
    '{"expectedVersion":1,"title":"mutated"}'::jsonb)$sql$, current_setting('r1.item')),
  'SY005', null, 'item updates are rejected on an archived checklist');
select throws_ok(format($sql$select workspace_api.archive_checklist_item(%L::uuid, 1)$sql$,
    current_setting('r1.item')),
  'SY005', null, 'item archival is rejected on an archived checklist');
select throws_ok(format($sql$select workspace_api.reorder_checklist_items(%L::uuid, 2, jsonb_build_array(%L))$sql$,
    current_setting('r1.list'), current_setting('r1.item')),
  'SY005', null, 'item reorder is rejected on an archived checklist');
select throws_ok(format($sql$select workspace_api.create_checklist_item(%L::uuid,
    '{"title":"late"}'::jsonb, %L, 'be05-r1-item-late')$sql$,
    current_setting('r1.list'), repeat('9', 64)),
  'SY005', null, 'item creation is rejected on an archived checklist');

reset role;
select is((select version from public.checklist_items where id = current_setting('r1.item')::uuid),
  1, 'rejected item mutations leave the archived checklist item unchanged');

select * from finish();
rollback;

