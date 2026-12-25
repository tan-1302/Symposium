-- =============================================================================
-- BE-07 / pgTAP 20 â€” authoritative dataset revisions, checklist backlinks,
-- workspace isolation, RLS/grants and concurrency invariants (migration 021).
-- Every test runs inside one disposable transaction; workspace A is the seeded
-- authorised owner workspace.
-- =============================================================================

create extension if not exists pgtap;
begin;
select plan(84);

reset role;
insert into auth.users (id, aud, role, email)
values ('55555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'be07.member@symposium.local')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '55555555-5555-4555-8555-555555555555', 'member')
on conflict do nothing;

insert into public.workspaces (id, owner_id, name)
values ('66666666-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555', 'BE07 workspace B')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '55555555-5555-4555-8555-555555555555', 'member')
on conflict do nothing;

insert into public.workspaces (id, owner_id, name)
values ('66666666-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555', 'BE07 workspace B')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('66666666-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555', 'owner')
on conflict do nothing;

set local role authenticated;
set local request.jwt.claims = '{"sub": "55555555-5555-4555-8555-555555555555", "role": "authenticated"}';

-- 1. Schema/table shape -------------------------------------------------------

select is(to_regclass('public.workspace_dataset_revisions') is not null, true,
  'workspace_dataset_revisions table exists');

select is((select jsonb_agg(attname order by attname)
    from pg_attribute
   where attrelid = 'public.workspace_dataset_revisions'::regclass
     and attnum > 0 and not attisdropped)::text,
  jsonb_build_array('dataset', 'revision', 'updated_at', 'workspace_id')::text,
  'workspace_dataset_revisions has exactly workspace_id, dataset, revision, updated_at');

select is((select count(*)::int from pg_constraint
    where conrelid = 'public.workspace_dataset_revisions'::regclass
      and conname = 'workspace_dataset_revisions_pkey'), 1,
  'composite primary key on (workspace_id, dataset)');

select is((select count(*)::int from pg_constraint
    where conrelid = 'public.workspace_dataset_revisions'::regclass
      and conname = 'workspace_dataset_revisions_dataset_check'
      and contype = 'c'), 1,
  'dataset vocabulary check is notes/checklists/collections');

select is((select count(*)::int from pg_constraint
    where conrelid = 'public.workspace_dataset_revisions'::regclass
      and conname = 'workspace_dataset_revisions_revision_check'
      and contype = 'c'), 1,
  'revision is non-negative');

select is((select relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'workspace_dataset_revisions'), 't',
  'RLS is enabled on workspace_dataset_revisions');

-- 2. No direct client access --------------------------------------------------

select is(has_table_privilege('anon', 'public.workspace_dataset_revisions', 'SELECT'), false,
  'anon cannot select workspace_dataset_revisions');
select is(has_table_privilege('authenticated', 'public.workspace_dataset_revisions', 'SELECT'), false,
  'authenticated cannot select workspace_dataset_revisions');
select is(has_table_privilege('authenticated', 'public.workspace_dataset_revisions', 'INSERT'), false,
  'authenticated cannot insert workspace_dataset_revisions');
select is(has_table_privilege('authenticated', 'public.workspace_dataset_revisions', 'UPDATE'), false,
  'authenticated cannot update workspace_dataset_revisions');
select is(has_table_privilege('authenticated', 'public.workspace_dataset_revisions', 'DELETE'), false,
  'authenticated cannot delete workspace_dataset_revisions');
select is(has_schema_privilege('anon', 'workspace_api', 'USAGE'), false,
  'anon has no usage on workspace_api schema');

select is(has_function_privilege('authenticated', 'private.bump_dataset_revision(uuid,text)', 'EXECUTE'), false,
  'authenticated cannot execute bump_dataset_revision');
select is(has_function_privilege('service_role', 'private.bump_dataset_revision(uuid,text)', 'EXECUTE'), true,
  'service_role can execute bump_dataset_revision');
select is(has_function_privilege('authenticated', 'private.dataset_revision(uuid,text)', 'EXECUTE'), false,
  'authenticated cannot execute private.dataset_revision directly');
select is(has_function_privilege('authenticated', 'workspace_api.get_dataset_revision(uuid,text)', 'EXECUTE'), true,
  'authenticated can execute the narrow workspace_api revision read wrapper');

-- 3. Revision initialisation for existing workspaces --------------------------

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '0',
  'workspace A notes revision starts at 0');
select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '0',
  'workspace A checklists revision starts at 0');
select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'collections')::text), '0',
  'workspace A collections revision starts at 0');

-- 4. Notes revision coverage --------------------------------------------------

select set_config('b7.note', (
  workspace_api.create_note('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object('title', 'BE07 revision note',
      'content', jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object('type', 'doc',
        'content', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'content',
          jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'revision note')))))),
      'tags', jsonb_build_array('revision')),
    repeat('5', 64), 'be07-note-create-1') ->> 'id'), true);

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '1',
  'note creation bumps the notes revision once');

select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"status":"all","limit":10,"offset":0}'::jsonb) ->> 'revision'), '1',
  'notes list revision equals post-create revision');

select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"status":"all","limit":10,"offset":0}'::jsonb) ->> 'total')::text, '1',
  'notes list reports total 1 alongside revision');

select is((workspace_api.update_note(current_setting('b7.note')::uuid, 1,
  jsonb_build_object('expectedVersion', 1, 'title', 'BE07 revision note edited')) ->> 'version'), '2',
  'note update increments version');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '2',
  'successful note update bumps the notes revision');

select is((workspace_api.archive_note(current_setting('b7.note')::uuid, 2) ->> 'status'), 'archived',
  'note archive sets archived status');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '3',
  'successful note archive bumps the notes revision');

select is((workspace_api.archive_note(current_setting('b7.note')::uuid, 3) ->> 'status'), 'archived',
  're-archiving an already archived note is an idempotent no-op');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '3',
  'idempotent archive no-op does not bump the notes revision');

select is((workspace_api.update_note(current_setting('b7.note')::uuid, 3,
  jsonb_build_object('expectedVersion', 3, 'status', 'active')) ->> 'status'), 'active',
  'note restore via status update works');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '4',
  'note restore bumps the notes revision');

select is((workspace_api.update_note(current_setting('b7.note')::uuid, 4,
  jsonb_build_object('expectedVersion', 4, 'tags', jsonb_build_array('revised'))) ->> 'tags'), '["revised"]',
  'note tag change is accepted');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '5',
  'note tag change bumps the notes revision');

select is((workspace_api.update_note(current_setting('b7.note')::uuid, 5,
  jsonb_build_object('expectedVersion', 5, 'entities', jsonb_build_array(
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001')))) ->> 'version'), '6',
  'note entity association change bumps the notes revision');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '6',
  'note entity association change leaves notes revision at 6');

create temporary table replay_note (id uuid);
insert into replay_note (id)
  select ((workspace_api.create_note('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object('title', 'BE07 replay note',
      'content', jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object('type', 'doc',
        'content', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'content',
          jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'replay note')))))),
      'tags', jsonb_build_array('replay')),
    repeat('6', 64), 'be07-note-replay-1') ->> 'id')::uuid);

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '7',
  'first replay-key note creation bumps the notes revision once');

select workspace_api.create_note('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object('title', 'BE07 replay note',
      'content', jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object('type', 'doc',
        'content', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'content',
          jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'replay note')))))),
      'tags', jsonb_build_array('replay')),
    repeat('6', 64), 'be07-note-replay-1') ->> 'id';

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '7',
  'idempotent note replay creates no new revision');

select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"status":"all","limit":10,"offset":0}'::jsonb) ->> 'total')::text, '2',
  'idempotent replay creates no additional note');

select throws_ok(format($sql$select workspace_api.update_note(%L::uuid, 99,
  jsonb_build_object('expectedVersion', 99, 'title', 'stale'))$sql$,
  current_setting('b7.note')::uuid), 'SY004', null, 'stale note update is a typed conflict');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '7',
  'stale note update does not bump the notes revision');

select throws_ok(format($sql$select workspace_api.update_note(%L::uuid, 6,
  jsonb_build_object('expectedVersion', 6, 'title', ''))$sql$,
  current_setting('b7.note')::uuid), 'SY005', null, 'empty title note update is rejected');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '7',
  'validation failure does not bump the notes revision');

-- 5. Checklist revision coverage ----------------------------------------------

select set_config('b7.list', (workspace_api.create_checklist('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"title":"BE07 revision checklist"}'::jsonb, repeat('7', 64), 'be07-checklist-1') ->> 'id'), true);

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '1',
  'checklist creation bumps the checklists revision');

select is((workspace_api.list_checklists('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"status":"all","limit":10,"offset":0}'::jsonb) ->> 'revision'), '1',
  'checklist list revision equals post-create revision');

select set_config('b7.item', (workspace_api.create_checklist_item(current_setting('b7.list')::uuid,
  '{"title":"Task A","entities":[{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}]}'::jsonb,
  repeat('8', 64), 'be07-item-a-1') ->> 'id'), true);

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '2',
  'checklist item creation bumps the checklists revision');

select is(workspace_api.update_checklist_item(current_setting('b7.item')::uuid, 1,
  '{"expectedVersion":1,"title":"Task A edited"}'::jsonb) ->> 'version', '2',
  'checklist item update increments version');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '3',
  'successful checklist item update bumps the checklists revision');

select is(workspace_api.update_checklist_item(current_setting('b7.item')::uuid, 2,
  '{"expectedVersion":2,"status":"done"}'::jsonb) ->> 'status', 'done',
  'checklist item completion records summary change');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '4',
  'checklist item summary change bumps the checklists revision');

select is(workspace_api.update_checklist_item(current_setting('b7.item')::uuid, 3,
  '{"expectedVersion":3,"status":"done"}'::jsonb) ->> 'version', '3',
  'repeated completion is an idempotent no-op');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '4',
  'idempotent item no-op does not bump the checklists revision');

select set_config('b7.item_b', (workspace_api.create_checklist_item(current_setting('b7.list')::uuid,
  '{"title":"Task B"}'::jsonb, repeat('9', 64), 'be07-item-b-1') ->> 'id'), true);

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '5',
  'second checklist item creation bumps the checklists revision');

select is(workspace_api.reorder_checklist_items(current_setting('b7.list')::uuid, 1,
  jsonb_build_array(current_setting('b7.item_b'), current_setting('b7.item'))) ->> 'version', '2',
  'checklist reorder increments checklist version');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '6',
  'checklist reorder bumps the checklists revision');

select is(workspace_api.archive_checklist_item(current_setting('b7.item')::uuid, 4) ->> 'archivedAt' is not null, 't',
  'checklist item archive succeeds');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '7',
  'successful checklist item archive bumps the checklists revision');

select is(workspace_api.archive_checklist(current_setting('b7.list')::uuid, 2) ->> 'status', 'archived',
  'checklist archive sets archived status');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '8',
  'successful checklist archive bumps the checklists revision');

-- 6. Collection revision coverage ---------------------------------------------

select set_config('b7.coll', (workspace_api.create_collection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"name":"BE07 revision collection"}'::jsonb, repeat('1', 64), 'be07-collection-1') ->> 'id'), true);

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'collections')::text), '1',
  'collection creation bumps the collections revision');

select is((workspace_api.list_collections('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"status":"all","limit":10,"offset":0}'::jsonb) ->> 'revision'), '1',
  'collection list revision equals post-create revision');

select is(jsonb_array_length(workspace_api.set_collection_members(current_setting('b7.coll')::uuid, 1,
  jsonb_build_array(
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001'),
    jsonb_build_object('type', 'connection', 'id', '20000000-0000-4000-8000-000000000001')
  )) -> 'members'), 2, 'collection membership replaces atomically');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'collections')::text), '2',
  'collection membership change bumps the collections revision');

select is(workspace_api.update_collection(current_setting('b7.coll')::uuid, 2,
  '{"expectedVersion":2,"name":"BE07 revised collection"}'::jsonb) ->> 'version', '3',
  'collection update increments version');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'collections')::text), '3',
  'successful collection update bumps the collections revision');

select is(workspace_api.archive_collection(current_setting('b7.coll')::uuid, 3) ->> 'status', 'archived',
  'collection archive sets archived status');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'collections')::text), '4',
  'successful collection archive bumps the collections revision');

-- 8. Cross-workspace isolation ----------------------------------------------

select set_config('b7.b_list', (workspace_api.create_checklist('66666666-6666-4666-8666-666666666666',
  '{"title":"workspace B checklist"}'::jsonb, repeat('4', 64), 'be07-isolation-1') ->> 'id'), true);

select is((workspace_api.get_dataset_revision('66666666-6666-4666-8666-666666666666', 'checklists')::text), '1',
  'workspace B checklist creation bumps workspace B checklists revision');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'notes')::text), '7',
  'workspace B mutation does not change workspace A notes revision');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'checklists')::text), '8',
  'workspace B mutation does not change workspace A checklists revision');

select is((workspace_api.get_dataset_revision('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'collections')::text), '4',
  'workspace B mutation does not change workspace A collections revision');

-- 7. Checklist item backlinks -------------------------------------------------

select set_config('b7.backlink_list', (workspace_api.create_checklist('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"title":"BE07 backlink checklist"}'::jsonb, repeat('2', 64), 'be07-backlink-1') ->> 'id'), true);

select set_config('b7.backlink_item', (workspace_api.create_checklist_item(current_setting('b7.backlink_list')::uuid,
  '{"title":"Backlinked task","entities":[{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}]}'::jsonb,
  repeat('3', 64), 'be07-backlink-item-1') ->> 'id'), true);

select set_config('b7.backlink_revision', (
  workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'observation', '10000000-0000-4000-8000-000000000001', 50, 0) ->> 'revision'), true);

select is(current_setting('b7.backlink_revision'), '10',
  'backlink response carries the current checklists dataset revision');

select is(
  (select count(*)::int from jsonb_array_elements(
     workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       'observation', '10000000-0000-4000-8000-000000000001', 50, 0) -> 'items') b
    where b ->> 'itemId' = current_setting('b7.backlink_item')), 1,
  'entity-scoped backlinks return the requested checklist item membership');

select is(
  (select count(*)::int from jsonb_array_elements(
      workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'observation', '10000000-0000-4000-8000-000000000001', 50, 0) -> 'items') b
    where b ->> 'itemId' = current_setting('b7.backlink_item')
      and b -> 'entities' @> jsonb_build_array(jsonb_build_object('type','observation','id','10000000-0000-4000-8000-000000000001'))
  ), 1,
  'backlink item entities confirm exact requested membership');

select is(
  (select count(*)::int from jsonb_array_elements(
     workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       'observation', '10000000-0000-4000-8000-000000000001', 50, 0) -> 'items') b
    where b ->> 'checklistStatus' <> 'active'), 0,
  'backlinks only include items on active checklists');

select throws_ok(
  $sql$select workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'invalid_type', '10000000-0000-4000-8000-000000000001', 50, 0)$sql$,
  'SY006', null, 'invalid backlink entity type is rejected');

select is(
  (select count(*)::int from jsonb_array_elements(
     workspace_api.list_checklist_item_backlinks('66666666-6666-4666-8666-666666666666',
       'observation', '10000000-0000-4000-8000-000000000001', 50, 0) -> 'items')), 0,
  'another authorized workspace sees no backlinks for workspace A entities');

select is(workspace_api.archive_checklist_item(current_setting('b7.backlink_item')::uuid, 1) ->> 'archivedAt' is not null, 't',
  'backlinked item can be archived');

select is(
  (select count(*)::int from jsonb_array_elements(
     workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       'observation', '10000000-0000-4000-8000-000000000001', 50, 0) -> 'items') b
    where b ->> 'itemId' = current_setting('b7.backlink_item')), 0,
  'archived items are excluded from backlinks');

-- 9. Backlink pagination --------------------------------------------------------

select set_config('b7.pag_list', (workspace_api.create_checklist('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"title":"BE07 pagination checklist"}'::jsonb, repeat('5', 64), 'be07-pagination-1') ->> 'id'), true);

select set_config('b7.pag_item_1', (workspace_api.create_checklist_item(current_setting('b7.pag_list')::uuid,
  '{"title":"Pag Item 1","entities":[{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}]}'::jsonb,
  repeat('6', 64), 'be07-pagination-item-1') ->> 'id'), true);

select set_config('b7.pag_item_2', (workspace_api.create_checklist_item(current_setting('b7.pag_list')::uuid,
  '{"title":"Pag Item 2","entities":[{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}]}'::jsonb,
  repeat('7', 64), 'be07-pagination-item-2') ->> 'id'), true);

select set_config('b7.pag_item_3', (workspace_api.create_checklist_item(current_setting('b7.pag_list')::uuid,
  '{"title":"Pag Item 3","entities":[{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}]}'::jsonb,
  repeat('8', 64), 'be07-pagination-item-3') ->> 'id'), true);

select set_config('b7.pag_item_4', (workspace_api.create_checklist_item(current_setting('b7.pag_list')::uuid,
  '{"title":"Pag Item 4","entities":[{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}]}'::jsonb,
  repeat('9', 64), 'be07-pagination-item-4') ->> 'id'), true);

select set_config('b7.pag_item_5', (workspace_api.create_checklist_item(current_setting('b7.pag_list')::uuid,
  '{"title":"Pag Item 5","entities":[{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}]}'::jsonb,
  repeat('0', 64), 'be07-pagination-item-5') ->> 'id'), true);

select is(jsonb_array_length(
  workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'observation', '10000000-0000-4000-8000-000000000001', 2, 0) -> 'items'), 2,
  'backlink page 1 returns 2 items with limit 2 offset 0');

select is((workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'observation', '10000000-0000-4000-8000-000000000001', 2, 0) ->> 'total')::text, '5',
  'backlink total reflects all 5 items, not current page size');

select is(jsonb_array_length(
  workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'observation', '10000000-0000-4000-8000-000000000001', 2, 2) -> 'items'), 2,
  'backlink page 2 returns 2 items with limit 2 offset 2');

select is(jsonb_array_length(
  workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'observation', '10000000-0000-4000-8000-000000000001', 2, 4) -> 'items'), 1,
  'backlink page 3 returns 1 item with limit 2 offset 4');

select is(jsonb_array_length(
  workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'observation', '10000000-0000-4000-8000-000000000001', 2, 6) -> 'items'), 0,
  'backlink page 4 returns 0 items beyond dataset');

select is((select count(*)::int from jsonb_array_elements(
    workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'observation', '10000000-0000-4000-8000-000000000001', 2, 0) -> 'items') a
  where exists (
    select 1 from jsonb_array_elements(
      workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'observation', '10000000-0000-4000-8000-000000000001', 2, 2) -> 'items') b
    where a ->> 'itemId' = b ->> 'itemId'
  )), 0,
  'backlink pages have no overlapping items');

select is((select string_agg(x->>'itemTitle', '|' order by (x->>'sortOrder')::int, x->>'itemId')
    from jsonb_array_elements(
      workspace_api.list_checklist_item_backlinks('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'observation', '10000000-0000-4000-8000-000000000001', 100, 0) -> 'items') x),
  'Pag Item 1|Pag Item 2|Pag Item 3|Pag Item 4|Pag Item 5',
  'backlink items are canonically ordered by sort_order then id');

reset role;

select * from finish();
rollback;


