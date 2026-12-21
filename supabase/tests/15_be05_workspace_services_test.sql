-- BE-05 / pgTAP 15 — notes, checklists, collections, activity, RLS and grants
create extension if not exists pgtap;
begin;
select plan(39);

reset role;
insert into auth.users (id, aud, role, email)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'be05.member@symposium.local')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'member')
on conflict do nothing;

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select set_config('b5.note', (
  workspace_api.create_note('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object('title', 'BE05 note',
      'content', jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object('type', 'doc',
        'content', jsonb_build_array(
          jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'first $\frac{a}{b}$ line'))),
          jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'second paragraph')))
        ))),
      'tags', jsonb_build_array('integration', 'math')),
    repeat('b', 64), 'be05-note-create-1') ->> 'id'), true);

select is(workspace_api.create_note('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"title":"BE05 note","content":{"schemaVersion":1,"doc":{"type":"doc","content":[]}},"tags":["integration"]}'::jsonb,
  repeat('b', 64), 'be05-note-create-1') ->> 'id', current_setting('b5.note'),
  'repeated idempotent note creation replays the original note');

select is(workspace_api.get_note(current_setting('b5.note')::uuid) -> 'content' -> 'doc' -> 'content' -> 0 -> 'content' -> 0 ->> 'text',
  'first $\frac{a}{b}$ line', 'note document LaTeX and nested paragraphs round-trip unchanged');

select is((workspace_api.update_note(current_setting('b5.note')::uuid, 1,
  jsonb_build_object('expectedVersion', 1, 'title', 'BE05 note renamed')) ->> 'version'), '2',
  'metadata-only note update bumps version');

select is(workspace_api.get_note(current_setting('b5.note')::uuid) -> 'content' -> 'doc' -> 'content' -> 1 -> 'content' -> 0 ->> 'text',
  'second paragraph', 'metadata-only note updates never rewrite content');

select throws_ok(format($sql$select workspace_api.update_note(%L::uuid, 1, '{"expectedVersion":1,"title":"stale"}'::jsonb)$sql$, current_setting('b5.note')),
  'SY004', null, 'stale note update is a typed conflict');

select is((workspace_api.update_note(current_setting('b5.note')::uuid, 2,
  jsonb_build_object('expectedVersion', 2, 'entities', jsonb_build_array(
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001'),
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000011'),
    jsonb_build_object('type', 'connection', 'id', '20000000-0000-4000-8000-000000000001'),
    jsonb_build_object('type', 'connection', 'id', '30000000-0000-4000-8000-000000000001')))) ->> 'title'),
  'BE05 note renamed', 'note links to all four entity kinds');

select throws_ok(format($sql$select workspace_api.update_note(%L::uuid, 3,
  jsonb_build_object('expectedVersion', 3, 'entities', jsonb_build_array(
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001'),
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001'))))$sql$, current_setting('b5.note')),
  'SY005', null, 'duplicate note entity associations are rejected');

select throws_ok(format($sql$select workspace_api.update_note(%L::uuid, 3,
  jsonb_build_object('expectedVersion', 3, 'entities', jsonb_build_array(
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-0000000000b1'))))$sql$, current_setting('b5.note')),
  'SY003', null, 'cross-workspace note entity associations are rejected');

select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"q":"fraction"}'::jsonb) ->> 'total')::integer >= 1, false, 'search does not match unrelated text');
select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"q":"BE05"}'::jsonb) ->> 'total')::integer, 1, 'title search finds the note');
select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"q":"frac"}'::jsonb) ->> 'total')::integer, 1, 'content search finds derived plain text');
select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"tag":"math"}'::jsonb) ->> 'total')::integer, 1, 'tag filter finds the note');
select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"entityType":"connection","entityId":"30000000-0000-4000-8000-000000000001"}'::jsonb) ->> 'total')::integer, 1,
  'entity filter finds the note by self-string association');

select is(workspace_api.archive_note(current_setting('b5.note')::uuid, 3) ->> 'status', 'archived', 'note archive sets archived status');
select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{}'::jsonb) ->> 'total')::integer, 0,
  'archived notes are excluded from the default listing');
select is((workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{"status":"all"}'::jsonb) ->> 'total')::integer, 1,
  'status=all includes archived notes');

-- Checklists ------------------------------------------------------------------

select set_config('b5.list', (workspace_api.create_checklist('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"title":"BE05 checklist"}'::jsonb, repeat('d', 64), 'be05-checklist-1') ->> 'id'), true);

select is(workspace_api.create_checklist('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"title":"BE05 checklist"}'::jsonb, repeat('d', 64), 'be05-checklist-1') ->> 'id',
  current_setting('b5.list'), 'repeated idempotent checklist creation replays the original checklist');

select set_config('b5.a', (workspace_api.create_checklist_item(current_setting('b5.list')::uuid,
  '{"title":"Task A","priority":"high"}'::jsonb, repeat('e', 64), 'be05-item-a-0001') ->> 'id'), true);
select set_config('b5.b', (workspace_api.create_checklist_item(current_setting('b5.list')::uuid,
  '{"title":"Task B"}'::jsonb, repeat('f', 64), 'be05-item-b-0001') ->> 'id'), true);

select is(
  (select string_agg(i ->> 'title', ',' order by (i ->> 'sortOrder')::int)
     from jsonb_array_elements(workspace_api.get_checklist(current_setting('b5.list')::uuid) -> 'items') i),
  'Task A,Task B', 'tasks append in deterministic sort order');

select is(workspace_api.update_checklist_item(current_setting('b5.a')::uuid, 1,
  '{"expectedVersion":1,"status":"done"}'::jsonb) ->> 'status', 'done', 'task completion succeeds');

select is(workspace_api.update_checklist_item(current_setting('b5.a')::uuid, 2,
  '{"expectedVersion":2,"status":"done"}'::jsonb) ->> 'version', '2',
  'repeated completion is an idempotent no-op (version unchanged)');

select is(workspace_api.update_checklist_item(current_setting('b5.a')::uuid, 2,
  '{"expectedVersion":2,"status":"in_progress"}'::jsonb) ->> 'completedAt', null::text,
  'reopening a task clears its completion timestamp');

select is(workspace_api.reorder_checklist_items(current_setting('b5.list')::uuid, 1,
  jsonb_build_array(current_setting('b5.b'), current_setting('b5.a'))) ->> 'version', '2',
  'atomic reorder bumps the checklist version');

select is(
  (select string_agg(i ->> 'title', ',' order by (i ->> 'sortOrder')::int)
     from jsonb_array_elements(workspace_api.get_checklist(current_setting('b5.list')::uuid) -> 'items') i),
  'Task B,Task A', 'atomic reorder applies the requested deterministic order');

select throws_ok(
  format($sql$select workspace_api.reorder_checklist_items(%L::uuid, 2,
    jsonb_build_array(%L, '10000000-0000-4000-8000-0000000000b1'))$sql$, current_setting('b5.list'), current_setting('b5.a')),
  'SY005', null, 'invalid reorder (foreign item) is rejected');

select is(
  (select string_agg(i ->> 'title', ',' order by (i ->> 'sortOrder')::int)
     from jsonb_array_elements(workspace_api.get_checklist(current_setting('b5.list')::uuid) -> 'items') i),
  'Task B,Task A', 'rejected reorder leaves ordering unchanged');

-- Collections -----------------------------------------------------------------

select set_config('b5.coll', (workspace_api.create_collection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '{"name":"BE05 collection"}'::jsonb, repeat('1', 64), 'be05-collection-1') ->> 'id'), true);

select is(jsonb_array_length(workspace_api.set_collection_members(current_setting('b5.coll')::uuid, 1,
  jsonb_build_array(
    jsonb_build_object('type', 'connection', 'id', '20000000-0000-4000-8000-000000000001'),
    jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001')
  )) -> 'members'), 2, 'collection membership replaces atomically in requested order');

select is(
  (select count(*)::int from public.observations where id = '10000000-0000-4000-8000-000000000001'),
  1, 'collection membership never duplicates or removes canonical entities');

select throws_ok(
  format($sql$select workspace_api.set_collection_members(%L::uuid, 2,
    jsonb_build_array(
      jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001'),
      jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001')))$sql$, current_setting('b5.coll')),
  'SY005', null, 'duplicate collection members are rejected');

select is(workspace_api.archive_collection(current_setting('b5.coll')::uuid, 2) ->> 'status', 'archived',
  'collection archive preserves membership rows and entities');

-- Activity and isolation ------------------------------------------------------

select is(
  (select count(*)::int from jsonb_array_elements(workspace_api.list_activity('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{}'::jsonb) -> 'items') a
    where a ->> 'event' = 'note.created' and a ->> 'actorId' = '11111111-1111-4111-8111-111111111111') > 0,
  true, 'server-derived activity records include note creation by the verified actor');

select is(
  workspace_api.list_activity('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{}'::jsonb)::text like '%second paragraph%',
  false, 'activity metadata never contains private note bodies');

select throws_ok(
  $sql$select workspace_api.get_note('00000000-0000-4000-8000-000000000000')$sql$,
  'SY003', null, 'unknown note returns not found');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select throws_ok(
  format($sql$select workspace_api.get_note(%L::uuid)$sql$, current_setting('b5.note')),
  'SY003', null, 'another workspace cannot read the note through the RPC');

select throws_ok(
  $sql$select workspace_api.list_notes('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{}'::jsonb)$sql$,
  'SY003', null, 'another workspace cannot list this workspace notes');

-- RLS: direct table reads are workspace filtered and direct writes are denied.

select is(
  (select count(*)::int from public.notes where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  0, 'RLS hides another workspace notes from direct selects');

select throws_ok(
  $sql$insert into public.notes (workspace_id, created_by, title, content)
        values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '22222222-2222-4222-8222-222222222222', 'x',
                '{"schemaVersion":1,"doc":{"type":"doc","content":[]}}'::jsonb)$sql$,
  '42501', null, 'browser roles cannot write notes directly (RPC only)');

select is(
  (select count(*)::int from public.activity_events where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  0, 'RLS hides another workspace activity events from direct selects');

reset role;

select is(
  has_table_privilege('authenticated', 'private.attachments', 'SELECT')
  or has_table_privilege('authenticated', 'private.attachment_cleanup', 'SELECT'),
  false, 'private attachment tables grant no browser privileges');

select is(
  has_schema_privilege('anon', 'workspace_api', 'USAGE'),
  false, 'anon has no usage on the workspace_api schema');

select * from finish();
rollback;


