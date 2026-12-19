-- BE-05 / pgTAP 16 — attachment metadata lifecycle, cleanup and storage config
create extension if not exists pgtap;
begin;
select plan(36);

reset role;
insert into auth.users (id, aud, role, email)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'be05.att@symposium.local')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'member')
on conflict do nothing;

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select set_config('b5.obs', '{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}'::jsonb::text, true);

select set_config('b5.a1', (workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  current_setting('b5.obs')::jsonb,
  '{"filename":"photo.png","mime":"image/png","bytes":68}'::jsonb) -> 'attachment' ->> 'id')::text, true);

select is(
  (workspace_api.prepare_attachment_finalize(current_setting('b5.a1')::uuid) ->> 'storagePath') like
    'workspace/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/%',
  true, 'intent generates an opaque server-side storage path under the workspace prefix');

select is(
  (workspace_api.prepare_attachment_finalize(current_setting('b5.a1')::uuid) ->> 'storagePath') like '%photo.png%',
  false, 'the original filename is never part of the storage path');

select throws_ok(
  $sql$select workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}'::jsonb,
    '{"filename":"evil.svg","mime":"image/svg+xml","bytes":100}'::jsonb)$sql$,
  'SY005', null, 'active/unsupported MIME types are rejected');

select throws_ok(
  $sql$select workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}'::jsonb,
    '{"filename":"big.png","mime":"image/png","bytes":6000000}'::jsonb)$sql$,
  'SY005', null, 'oversized attachments are rejected');

select throws_ok(
  $sql$select workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"type":"observation","id":"10000000-0000-4000-8000-000000000001"}'::jsonb,
    '{"filename":"../evil.png","mime":"image/png","bytes":10}'::jsonb)$sql$,
  'SY005', null, 'path traversal filenames are rejected');

select throws_ok(
  $sql$select workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"type":"observation","id":"10000000-0000-4000-8000-0000000000b1"}'::jsonb,
    '{"filename":"cross.png","mime":"image/png","bytes":68}'::jsonb)$sql$,
  'SY003', null, 'attachment parents must belong to the caller workspace');

select throws_ok(
  format($sql$select workspace_api.finalize_attachment(%L::uuid, 99, true, null)$sql$, current_setting('b5.a1')),
  'SY005', null, 'finalization rejects a byte-size mismatch');

select throws_ok(
  format($sql$select workspace_api.finalize_attachment(%L::uuid, 68, false, null)$sql$, current_setting('b5.a1')),
  'SY005', null, 'finalization rejects a mismatched file signature');

select is(workspace_api.finalize_attachment(current_setting('b5.a1')::uuid, 68, true, 'sha256:abc') ->> 'state',
  'ready', 'conditional finalization transitions a pending intent to ready');

select is(workspace_api.finalize_attachment(current_setting('b5.a1')::uuid, 68, true, null) ->> 'state',
  'ready', 'repeated finalization of a ready attachment returns the prior result');

select is(workspace_api.fail_attachment(current_setting('b5.a1')::uuid) ->> 'state',
  'ready', 'failure marking never downgrades a ready attachment');

select is(workspace_api.get_attachment_content(current_setting('b5.a1')::uuid) ->> 'bucket',
  'attachments', 'authorized content lookup uses the private attachments bucket');

select is(workspace_api.remove_attachment(current_setting('b5.a1')::uuid) ->> 'state',
  'deleting', 'removing a ready attachment schedules a deleting tombstone');

select throws_ok(
  format($sql$select workspace_api.get_attachment_content(%L::uuid)$sql$, current_setting('b5.a1')),
  'SY003', null, 'removed attachments are no longer readable');

select throws_ok(
  format($sql$select workspace_api.finalize_attachment(%L::uuid, 68, true, null)$sql$, current_setting('b5.a1')),
  'SY003', null, 'a removed attachment can never be finalized or resurrected');

select is(
  (select count(*)::int from jsonb_array_elements(workspace_api.list_attachments(current_setting('b5.obs')::jsonb)) x
    where x ->> 'id' = current_setting('b5.a1')),
  0, 'removed attachments are excluded from the listing');

select set_config('b5.a2', (workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  current_setting('b5.obs')::jsonb, '{"filename":"early.png","mime":"image/png","bytes":68}'::jsonb) -> 'attachment' ->> 'id')::text, true);
select is(workspace_api.remove_attachment(current_setting('b5.a2')::uuid) ->> 'state', 'deleting',
  'removal before upload succeeds');
select throws_ok(format($sql$select workspace_api.finalize_attachment(%L::uuid, 68, true, null)$sql$, current_setting('b5.a2')),
  'SY003', null, 'finalization after removal-before-upload is refused');

select set_config('b5.a3', (workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  current_setting('b5.obs')::jsonb, '{"filename":"owner.png","mime":"image/png","bytes":68}'::jsonb) -> 'attachment' ->> 'id')::text, true);

set local request.jwt.claims = '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated"}';
select throws_ok(format($sql$select workspace_api.finalize_attachment(%L::uuid, 68, true, null)$sql$, current_setting('b5.a3')),
  'SY003', null, 'another workspace member cannot finalize the owner upload intent');
select throws_ok(format($sql$select workspace_api.remove_attachment(%L::uuid)$sql$, current_setting('b5.a3')),
  'SY003', null, 'another workspace member cannot remove the owner attachment');
select is(jsonb_array_length(workspace_api.list_attachments(current_setting('b5.obs')::jsonb)) >= 1, true,
  'workspace members can list parent attachments');

set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(workspace_api.fail_attachment(current_setting('b5.a3')::uuid) ->> 'state', 'failed', 'a pending intent can be marked failed');
select throws_ok(format($sql$select workspace_api.finalize_attachment(%L::uuid, 68, true, null)$sql$, current_setting('b5.a3')),
  'SY005', null, 'a failed upload cannot be finalized');

select set_config('b5.a4', (workspace_api.create_attachment_intent('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  current_setting('b5.obs')::jsonb, '{"filename":"old.png","mime":"image/png","bytes":68}'::jsonb) -> 'attachment' ->> 'id')::text, true);
reset role;
update private.attachments set expires_at = pg_catalog.now() - interval '1 minute' where id = current_setting('b5.a4')::uuid;
set local role authenticated;
select throws_ok(format($sql$select workspace_api.finalize_attachment(%L::uuid, 68, true, null)$sql$, current_setting('b5.a4')),
  'SY004', null, 'finalization of an expired upload intent is refused');

select is(
  (select count(*)::int from jsonb_array_elements(workspace_api.list_attachment_cleanup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 50) -> 'items') x
    where x ->> 'attachmentId' = current_setting('b5.a4') and x ->> 'reason' = 'expired_intent'),
  1, 'the durable cleanup queue receives expired upload intents');

-- Cleanup completion (retry + idempotent completion) --------------------------

select set_config('b5.clean',
  (select c ->> 'id' from jsonb_array_elements(
     workspace_api.list_attachment_cleanup('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 50) -> 'items') c
    where c ->> 'attachmentId' = current_setting('b5.a1') limit 1), true);

select is(workspace_api.complete_attachment_cleanup(current_setting('b5.clean')::uuid, false, 'storage down') ->> 'state',
  'pending', 'a failed storage cleanup stays pending for retry');
select is((workspace_api.complete_attachment_cleanup(current_setting('b5.clean')::uuid, false, 'again') ->> 'attempts'),
  '2', 'cleanup attempts increment on retry');
select is(workspace_api.complete_attachment_cleanup(current_setting('b5.clean')::uuid, true, null) ->> 'state',
  'complete', 'successful cleanup completes the durable row');
select is(workspace_api.complete_attachment_cleanup(current_setting('b5.clean')::uuid, true, null) ->> 'attempts',
  '3', 'repeated cleanup completion is idempotent');

reset role;
select is((select count(*)::int from private.attachments where id = current_setting('b5.a1')::uuid),
  0, 'completed cleanup deletes attachment metadata');
select is((select count(*)::int from storage.buckets where id = 'attachments' and public = false
  and file_size_limit = 5242880 and pg_catalog.cardinality(allowed_mime_types) = 5),
  1, 'the private attachments bucket is configured with the approved 5 MiB and MIME limits');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'),
  0, 'no permissive storage policies exist for browser roles (deny by default)');
select is(has_function_privilege('anon', 'workspace_api.finalize_attachment(uuid,bigint,boolean,text)', 'EXECUTE'),
  false, 'anon cannot execute attachment lifecycle RPCs');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select throws_ok(
  $sql$select count(*) from private.attachments$sql$, '42501', null,
  'browser roles cannot read private attachment metadata directly');
select is(
  exists (
    select 1 from jsonb_array_elements(
      workspace_api.list_activity('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        ('{"entityType":"attachment","entityId":"' || current_setting('b5.a2') || '"}')::jsonb) -> 'items') e
     where e ->> 'event' = 'attachment.removed'
  ),
  true, 'attachment lifecycle events are recorded in activity');
select is(
  workspace_api.list_activity('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '{}'::jsonb)::text like '%workspace/aaaaaaaa%',
  false, 'activity metadata never includes storage object paths');

select * from finish();
rollback;


