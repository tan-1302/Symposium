-- =============================================================================
-- BE-01 / pgTAP 07 — graph layout ownership, versioning and batch patches
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(18);

-- Normalize the seeded layout so this suite is deterministic even after an
-- ad-hoc probe (everything here is rolled back at the end of the file).
update public.graph_layouts
   set version = 1
 where id = '40000000-0000-4000-8000-000000000001';

update public.graph_layout_positions
   set x = 0, y = 0, pinned = false
 where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
   and observation_id = '10000000-0000-4000-8000-000000000001';

update public.graph_layout_positions
   set x = 320, y = 0, pinned = false
 where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
   and observation_id = '10000000-0000-4000-8000-000000000002';

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

create temp table layout_probe on commit drop as
select
  api.get_layout('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas') as canvas_before,
  api.get_layout('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'focus') as focus_layout;

select is(
  (select canvas_before ->> 'version' from layout_probe),
  '1',
  'the seeded canvas layout starts at version 1'
);

select is(
  (select count(*)::integer from jsonb_object_keys(
     (select canvas_before -> 'positions' from layout_probe))),
  6,
  'the seeded canvas layout holds six positions'
);

select isnt(
  (select canvas_before ->> 'id' from layout_probe),
  (select focus_layout ->> 'id' from layout_probe),
  'each view has its own layout'
);

select is(
  (select focus_layout ->> 'version' from layout_probe),
  '1',
  'a first read of another view creates version 1'
);

create temp table patch_probe on commit drop as
select api.patch_layout(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'canvas',
  1,
  '[{"observationId": "10000000-0000-4000-8000-000000000001", "x": 42, "y": 43, "pinned": true}]'::jsonb,
  '{"x": 10, "y": 20, "zoom": 1.5}'::jsonb
) as after_patch;

select is(
  (select after_patch ->> 'version' from patch_probe),
  '2',
  'a patch increments the layout version'
);

select is(
  (select (after_patch -> 'positions' -> '10000000-0000-4000-8000-000000000001' ->> 'x')::numeric
     from patch_probe),
  42::numeric,
  'the patched position is stored'
);

select is(
  (select (after_patch -> 'positions' -> '10000000-0000-4000-8000-000000000002' ->> 'x')::numeric
     from patch_probe),
  320::numeric,
  'an untouched position keeps its previous value'
);

select is(
  (select (after_patch -> 'viewport' ->> 'zoom')::numeric from patch_probe),
  1.5::numeric,
  'the viewport metadata is updated with the patch'
);

select throws_ok(
  $sql$select api.patch_layout(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas', 1,
         '[{"observationId": "10000000-0000-4000-8000-000000000001", "x": 1, "y": 1}]'::jsonb,
         null)$sql$,
  'SY004', null,
  'a patch at a stale version is a conflict'
);

select throws_ok(
  $sql$select api.patch_layout(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas', 2,
         '[{"observationId": "10000000-0000-4000-8000-000000000001", "x": 1, "y": 1},
           {"observationId": "99999999-9999-4999-8999-999999999999", "x": 2, "y": 2}]'::jsonb,
         null)$sql$,
  'SY005', null,
  'a patch containing an unknown node fails'
);

select is(
  (select (api.get_layout('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas') ->> 'version')),
  '2',
  'a rejected patch does not advance the layout version'
);

select is(
  (select (api.get_layout('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas')
            -> 'positions' -> '10000000-0000-4000-8000-000000000001' ->> 'x')::numeric),
  42::numeric,
  'a rejected patch does not apply its first position either'
);

select throws_ok(
  $sql$select api.patch_layout(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas', 2,
         '[{"observationId": "10000000-0000-4000-8000-000000000001", "x": 10000000, "y": 0}]'::jsonb,
         null)$sql$,
  'SY005', null,
  'an out-of-bounds coordinate is rejected'
);

select throws_ok(
  $sql$select api.patch_layout(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas', 2,
         '[{"observationId": "10000000-0000-4000-8000-000000000001", "x": 1, "y": 1},
           {"observationId": "10000000-0000-4000-8000-000000000001", "x": 2, "y": 2}]'::jsonb,
         null)$sql$,
  'SY005', null,
  'a duplicated node in one patch is rejected'
);

select throws_ok(
  $sql$select api.patch_layout(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas', 2,
         '[{"observationId": "10000000-0000-4000-8000-0000000000b1", "x": 1, "y": 1}]'::jsonb,
         null)$sql$,
  'SY005', null,
  'a node from another workspace cannot be positioned'
);

select throws_ok(
  $sql$select api.patch_layout(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'canvas', 2,
         '[]'::jsonb, '{"x": 0, "y": 0, "zoom": 9}'::jsonb)$sql$,
  'SY005', null,
  'an out-of-range viewport zoom is rejected'
);

reset role;

-- A second user gets an independent layout for the same view.
set local role authenticated;
set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

create temp table other_layout_probe on commit drop as
select api.get_layout('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'canvas') as canvas_b;

select isnt(
  (select canvas_b ->> 'id' from other_layout_probe),
  (select canvas_before ->> 'id' from layout_probe),
  'layouts are independent per user and view'
);

select is(
  (select count(*)::integer from public.graph_layouts),
  1,
  'the second user only sees their own layout'
);

reset role;

select * from finish();
rollback;
