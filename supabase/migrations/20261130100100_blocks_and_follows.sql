-- ============================================================================
-- Phase 5a — migration B: blocks and follows
--
-- Spec: docs/plans/phase-5a-personal-area.md §2 decisions 7 and 13, §3.5,
-- §4.2; ADR 0027.
--
-- 1. visibility.profile_visible(target): mirror of canViewProfile, the same
--    predicate as the profiles_select policy (20261122100200) behind the
--    viewer_reads_app gate (20261122100350). Functions and counts call it.
--    (The plan lists it under migration C; can_follow below needs it first.)
-- 2. Blocking deletes follows in both directions; unblocking restores none.
--    Existing follows across a block are removed once here, so the data
--    already satisfies the rule.
-- 3. public.my_blocked_users: the blocked user's profile is hidden from the
--    blocker by RLS, so this is the only way to list them. Name and preset
--    only, never a photo. A banned or deleted user is left out: a banned
--    profile is hidden from everyone.
-- 4. Follow inserts go through visibility.can_follow (mirror of canFollow):
--    not self, not already following, profile visible, and the target accepts
--    followers without approval (approval-only waits for Phase 7 requests).
-- ============================================================================

-- --- 1 ------------------------------------------------------------------------
create function visibility.profile_visible(target uuid)
  returns boolean language sql stable security definer set search_path = '' as $$
  select visibility.viewer_reads_app() and exists (
    select 1 from public.profiles p
     where p.id = target
       and p.account_status <> 'banned'
       and (p.id = auth.uid() or (p.account_status <> 'deleted' and not visibility.is_blocked_with(p.id)))
  );
$$;

-- --- 2 ------------------------------------------------------------------------
create function public.blocks_after_insert()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows f
   where (f.follower_id = new.blocker_id and f.followed_id = new.blocked_id)
      or (f.follower_id = new.blocked_id and f.followed_id = new.blocker_id);
  return null;
end;
$$;

create trigger blocks_after_insert after insert on public.blocks
  for each row execute function public.blocks_after_insert();

delete from public.follows f
 using public.blocks b
 where (f.follower_id = b.blocker_id and f.followed_id = b.blocked_id)
    or (f.follower_id = b.blocked_id and f.followed_id = b.blocker_id);

-- --- 3 ------------------------------------------------------------------------
-- Keyset (blocked_at, blocked_id) descending; p_cursor_id breaks ties.
create function public.my_blocked_users(
  p_cursor timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 30
) returns table (blocked_id uuid, display_name text, avatar_preset text, blocked_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select b.blocked_id, p.display_name, p.avatar_preset, b.created_at
    from public.blocks b
    join public.profiles p on p.id = b.blocked_id
   where b.blocker_id = auth.uid()
     and visibility.viewer_reads_app()
     and p.account_status not in ('banned', 'deleted')
     and (p_cursor is null
          or (b.created_at, b.blocked_id) < (p_cursor, coalesce(p_cursor_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
   order by b.created_at desc, b.blocked_id desc
   limit least(coalesce(p_limit, 30), 100);
$$;

-- --- 4 ------------------------------------------------------------------------
create function visibility.can_follow(target uuid)
  returns boolean language sql stable security definer set search_path = '' as $$
  select target is distinct from auth.uid()
     and not visibility.viewer_follows(target)
     and visibility.profile_visible(target)
     and exists (select 1 from public.profiles p where p.id = target and p.who_can_follow = 'everyone');
$$;

-- 20260711000003_rls_policies.sql body; can_follow subsumes the block check.
drop policy follows_insert_self on public.follows;
create policy follows_insert_self on public.follows for insert to authenticated
  with check (follower_id = auth.uid() and visibility.can_follow(followed_id));

-- --- grants ---------------------------------------------------------------------
revoke all on function
  visibility.profile_visible(uuid),
  visibility.can_follow(uuid),
  public.blocks_after_insert(),
  public.my_blocked_users(timestamptz, uuid, integer)
  from public, anon;
grant execute on function
  visibility.profile_visible(uuid),
  visibility.can_follow(uuid),
  public.my_blocked_users(timestamptz, uuid, integer)
  to authenticated, service_role;
