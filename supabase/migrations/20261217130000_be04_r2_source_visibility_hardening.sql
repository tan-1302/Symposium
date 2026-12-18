-- =============================================================================
-- Symposium BE-04-R2 / workspace-scoped, index-friendly source visibility
-- -----------------------------------------------------------------------------
-- Forward-only migration 013 (001..012 untouched). Hardens the BE-04-R1
-- `private.visible_sources` view without changing product semantics:
--   1. Defense-in-depth workspace membership: a source is only visible when
--      `private.is_workspace_member(workspace_id)` holds for the caller. The
--      ownership/membership decision is delegated to the canonical helper, but
--      it is evaluated once per caller membership (hashed `IN` subquery) instead
--      of once per source row: calling the helper per row was measured at
--      ~62 ms for 4,000 sources vs ~8.5 ms here (see docs/BE-04-RESEARCH.md §9).
--   2. The `post_reveal` blocking predicates are correlated on
--      `(workspace_id, source_id)` with `NOT EXISTS` instead of two unscoped,
--      workspace-wide `NOT IN` subqueries. The planner decorrelates them into
--      hash anti joins over the caller's workspace link rows only.
--   3. Reveal rules are unchanged: pinned links gate on that exact revision,
--      revision-less links gate on the entity active revision, and an
--      unresolved gating revision keeps the source hidden (fail closed).
--   4. No new source-link index is added: the proposed partial indexes
--      `(workspace_id, source_id) WHERE visibility = 'post_reveal'` were
--      measured and are not chosen by the planner for this plan shape (the
--      entity join needs `observation_id` / `connection_id`), so they would add
--      write overhead without a query benefit.
-- No table, row, grant or exposure is changed; the view stays revoked from
-- `public`/`anon`/`authenticated` and `service_role` keeps SELECT.
-- =============================================================================

begin;

create or replace view private.visible_sources as
select s.*
  from private.sources s
 where auth.uid() is not null
   -- Defense-in-depth: the caller must be a member of the source workspace.
   -- Evaluated through the canonical helper once per caller membership.
   and s.workspace_id in (
     select m.workspace_id
       from private.workspace_members m
      where m.user_id = auth.uid()
        and private.is_workspace_member(m.workspace_id)
   )
   and not exists (
     select 1
       from private.observation_sources os
       left join public.observations o
         on o.workspace_id = os.workspace_id
        and o.id = os.observation_id
      where os.workspace_id = s.workspace_id
        and os.source_id = s.id
        and os.visibility = 'post_reveal'
        and not exists (
          select 1
            from private.observation_reveals rv
           where rv.workspace_id = os.workspace_id
             and rv.user_id = auth.uid()
             and rv.revision_id = coalesce(os.revision_id, o.active_revision_id)
        )
   )
   and not exists (
     select 1
       from private.connection_sources cs
       left join public.connections c
         on c.workspace_id = cs.workspace_id
        and c.id = cs.connection_id
      where cs.workspace_id = s.workspace_id
        and cs.source_id = s.id
        and cs.visibility = 'post_reveal'
        and not exists (
          select 1
            from private.connection_reveals rv
           where rv.workspace_id = cs.workspace_id
             and rv.user_id = auth.uid()
             and rv.revision_id = coalesce(cs.revision_id, c.active_revision_id)
        )
   );

comment on view private.visible_sources is
  'Workspace sources visible to the current user. Requires workspace membership (private.is_workspace_member) and hides a source while any post_reveal link of it is not yet revealed for auth.uid() (pinned links need that exact revision, revision-less links need the entity active revision; an unresolved gating revision stays hidden).';

-- Re-assert the BE-04-R1 ACLs after replacing the view definition.
revoke all on private.visible_sources from public;
revoke all on private.visible_sources from anon;
revoke all on private.visible_sources from authenticated;
grant select on private.visible_sources to service_role;

commit;
