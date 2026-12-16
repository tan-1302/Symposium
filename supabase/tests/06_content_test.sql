-- =============================================================================
-- BE-01 / pgTAP 06 — personal document validation and exact LaTeX round-trip
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(30);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "content": [{"type": "text", "text": "hello"}]},
       {"type": "blockMath", "attrs": {"latex": "E = h f"}}]}}'::jsonb),
  null,
  'a valid personal document passes the database guard'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [{"type": "script"}]}}'::jsonb),
  'unsupported_node',
  'an unsupported node type is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [{"type": "text", "text": "block"}]}}'::jsonb),
  'invalid_nesting',
  'text cannot appear directly inside the document root'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "blockMath", "attrs": {"latex": "x"}, "marks": [{"type": "bold"}]}]}}'::jsonb),
  'marks_on_non_text',
  'marks are only allowed on text nodes'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [{"type": "paragraph"}]}}'::jsonb),
  null,
  'an empty paragraph is valid'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "content": [
         {"type": "text", "text": "link", "marks": [
           {"type": "link", "attrs": {"href": "javascript:alert(1)"}}]}]}]}}'::jsonb),
  'unsafe_link',
  'a javascript: link is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "blockMath", "attrs": {"latex": "\\input{secret}"}}]}}'::jsonb),
  'latex_unsafe_command',
  'a file-reading LaTeX command is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "blockMath", "attrs": {"latex": "\\frac{1}{2}"}},
       {"type": "heading", "attrs": {"level": 2, "onClick": "steal()"}}]}}'::jsonb),
  'unexpected_attrs',
  'an undeclared node attribute is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "image", "attrs": {"alt": "no attachment"}}]}}'::jsonb),
  'invalid_attachment_id',
  'an image node requires an attachment UUID'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "entityReference", "attrs": {"entityRef": {"type": "note", "id": "10000000-0000-4000-8000-000000000001"}}}]}}'::jsonb),
  'invalid_entity_ref',
  'an entity reference must name a graph entity family'
);

select is(
  private.rich_doc_violation(
    jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object('type', 'doc', 'content',
      (select jsonb_agg(jsonb_build_object('type', 'paragraph', 'content',
                jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'x'))))
         from generate_series(1, 2100))))),
  'document_too_many_nodes',
  'a document above the node limit is rejected'
);

select is(
  private.rich_doc_violation(
    jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object('type', 'doc', 'content',
      (select jsonb_agg(jsonb_build_object('type', 'paragraph', 'content',
                jsonb_build_array(jsonb_build_object('type', 'text', 'text', repeat('x', 2500)))))
         from generate_series(1, 200))))),
  'document_too_large',
  'a document above the serialized size limit is rejected'
);

with recursive deep as (
  select 1 as depth, '{"type": "blockquote", "content": []}'::jsonb as node
  union all
  select depth + 1,
         jsonb_build_object('type', 'blockquote', 'content', jsonb_build_array(node))
    from deep
   where depth < 70
)
select is(
  private.rich_doc_violation(
    jsonb_build_object(
      'schemaVersion', 1,
      'doc', jsonb_build_object(
        'type', 'doc',
        'content', jsonb_build_array(
          (select node from deep order by depth desc limit 1))))),
  'document_too_deep',
  'a document above the nesting limit is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 2, "doc": {"type": "doc", "content": []}}'::jsonb),
  'unsupported_schema_version',
  'an unknown document schema version is refused, not silently rewritten'
);

select is(
  private.latex_violation(repeat('a', 4000)),
  null,
  'LaTeX at exactly the length boundary is accepted'
);

select is(
  private.latex_violation(repeat('a', 4001)),
  'latex_too_long',
  'LaTeX above the length boundary is rejected'
);

-- BE-01-R1 / F2: the SQL guard must match LIMITS.blockText (20 000), not 8 000.
select is(
  private.rich_doc_violation(
    jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object(
      'type', 'doc', 'content', jsonb_build_array(
        jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
          jsonb_build_object('type', 'text', 'text', repeat('x', 20000)))))))),
  null,
  'a text node at the 20 000 boundary is accepted'
);

select is(
  private.rich_doc_violation(
    jsonb_build_object('schemaVersion', 1, 'doc', jsonb_build_object(
      'type', 'doc', 'content', jsonb_build_array(
        jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
          jsonb_build_object('type', 'text', 'text', repeat('x', 20001)))))))),
  'text_too_long',
  'a text node one character above the boundary is rejected'
);

-- BE-01-R1 / F3: shapes the shared schema rejects must not be stored.
select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "content": [{"type": "text", "text": null}]}]}}'::jsonb),
  'text_required',
  'a JSON null text field on a text node is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "text": null}]}}'::jsonb),
  'text_on_non_text_node',
  'a JSON null text field on a non-text node is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "text": ""}]}}'::jsonb),
  null,
  'an empty text key on a non-text node matches the shared schema'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "content": [
         {"type": "entityReference", "attrs": {
            "entityRef": {"type": "observation", "id": "10000000-0000-4000-8000-000000000001"},
            "label": ""}}]}]}}'::jsonb),
  'invalid_entity_ref_label',
  'an empty entityReference label is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "content": [
         {"type": "entityReference", "attrs": {
            "entityRef": {"type": "observation", "id": "10000000-0000-4000-8000-000000000001"},
            "label": null}}]}]}}'::jsonb),
  'invalid_entity_ref_label',
  'a JSON null entityReference label is rejected'
);

select is(
  private.rich_doc_violation(
    '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
       {"type": "paragraph", "content": [
         {"type": "entityReference", "attrs": {
            "entityRef": {"type": "observation", "id": "10000000-0000-4000-8000-000000000001"},
            "label": "Wave function"}}]}]}}'::jsonb),
  null,
  'a valid non-empty entityReference label is accepted'
);

-- Exact source preservation through JSONB and the RPC boundary.
set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

-- BE-01-R1 / F2: end-to-end proof that the RPC now accepts what the shared
-- schema accepts (a 9 000-character text node, previously blocked at 8 000).
select lives_ok(
  $sql$select api.create_research_entry(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         jsonb_build_object(
           'entityRef', jsonb_build_object(
             'type', 'observation',
             'id', '10000000-0000-4000-8000-000000000002'
           ),
           'type', 'raw_thought',
           'content', jsonb_build_object(
             'schemaVersion', 1,
             'doc', jsonb_build_object(
               'type', 'doc',
               'content', jsonb_build_array(
                 jsonb_build_object(
                   'type', 'paragraph',
                   'content', jsonb_build_array(
                     jsonb_build_object('type', 'text', 'text', repeat('y', 9000))
                   )
                 )
               )
             )
           )
         ),
         repeat('c', 64),
         'boundary-text-key-1'
       )$sql$,
  'the RPC accepts a 9 000-character text node after the limit alignment'
);


create temp table latex_probe on commit drop as
with expected as (
  select $latex$F(\omega)=\int_{-\infty}^{\infty} f(t)e^{-i\omega t}\,dt$latex$
         || chr(10)
         || $latex$\frac{d}{dx}x^2=2x$latex$
         || chr(9)
         || $latex$50\% \text{ of } \alpha$latex$ as v
), created as (
  select v,
         api.create_research_entry(
           'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
           jsonb_build_object(
             'entityRef', jsonb_build_object(
               'type', 'observation',
               'id', '10000000-0000-4000-8000-000000000002'
             ),
             'type', 'investigation',
             'content', jsonb_build_object(
               'schemaVersion', 1,
               'doc', jsonb_build_object(
                 'type', 'doc',
                 'content', jsonb_build_array(
                   jsonb_build_object(
                     'type', 'blockMath',
                     'attrs', jsonb_build_object('latex', v)
                   )
                 )
               )
             )
           ),
           repeat('e', 64),
           'latex-key-00001'
         ) as entry
    from expected
)
select v as expected, entry from created;

select is(
  (select entry -> 'content' -> 'doc' -> 'content' -> 0 -> 'attrs' ->> 'latex'
     from latex_probe),
  (select expected from latex_probe),
  'LaTeX with backslashes, newline, tab and percent round-trips exactly'
);

select is(
  (select content #>> '{doc,content,0,attrs,latex}'
     from public.research_entries
    where id = ((select entry ->> 'id' from latex_probe)::uuid)),
  (select expected from latex_probe),
  'the stored JSONB preserves the exact LaTeX source'
);

select is(
  (select position(chr(92) in (entry -> 'content' -> 'doc' -> 'content' -> 0 -> 'attrs' ->> 'latex'))
     from latex_probe),
  3,
  'the first LaTeX backslash survives at its original position'
);

select throws_ok(
  $sql$select api.create_research_entry(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         jsonb_build_object(
           'entityRef', jsonb_build_object(
             'type', 'observation',
             'id', '10000000-0000-4000-8000-000000000002'
           ),
           'type', 'hypothesis',
           'content', jsonb_build_object(
             'schemaVersion', 1,
             'doc', jsonb_build_object(
               'type', 'doc',
               'content', jsonb_build_array(
                 jsonb_build_object(
                   'type', 'blockMath',
                   'attrs', jsonb_build_object('latex', '\input{secret}')
                 )
               )
             )
           )
         ),
         repeat('d', 64),
         'unsafe-latex-key-1'
       )$sql$,
  'SY005', null,
  'the RPC refuses an unsafe LaTeX document'
);

reset role;

select throws_ok(
  $sql$insert into public.observations
         (workspace_id, created_by, kind, origin, title, raw_context)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'self_observation', 'self_observation', 'unsafe context',
               '{"schemaVersion": 1, "doc": {"type": "doc", "content": [
                  {"type": "paragraph", "content": [
                    {"type": "text", "text": "x", "marks": [
                      {"type": "link", "attrs": {"href": "data:text/html,<script>"}}]}]}]}}'::jsonb)$sql$,
  'SY005', null,
  'the raw-context trigger rejects an unsafe personal document'
);

select * from finish();
rollback;
