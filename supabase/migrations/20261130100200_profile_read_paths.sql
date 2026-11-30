-- ============================================================================
-- Phase 5a — migration C: profile read paths
--
-- Spec: docs/plans/phase-5a-personal-area.md §2 decisions 2, 11, 14, 15, §3,
-- §4.3; ADR 0026. Mirrors in packages/visibility-policy: canViewProfile
-- (visibility.profile_visible, migration B), isProfilePost,
-- canAppearInProfileGrid, canViewFollowList, countsGroupMembership.
--
-- Every read path is SECURITY INVOKER (RLS decides which posts, media and
-- profiles exist for the caller; media comes through media_items_visible),
-- except the counts, which count rows the caller cannot enumerate and return
-- only a number (invariant #5). A count about a profile the caller cannot see
-- is NULL; for a caller who does not read the app (banned, staff) the existing
-- counts keep answering 0 (20261122100360 §5).
--
-- Post rows have the feed_page post columns (id … published_at, audiences,
-- media), so the client maps them with the feed's mapping; placement and
-- sort_key are feed-only and absent. Keyset paging is (timestamp, id)
-- descending everywhere.
-- ============================================================================

-- --- profile posts ---------------------------------------------------------------
-- Mirror of isProfilePost. Takes the row (as post_visible does), so it answers
-- only about posts the caller can already read.
create function visibility.is_profile_post(p public.posts)
  returns boolean language sql stable security definer set search_path = '' as $$
  select p.status = 'published'
     and p.source_kind = 'profile'
     and p.removed_at is null
     and p.deleted_by_owner_at is null
     and not exists (select 1 from public.post_audiences a where a.post_id = p.id and a.kind = 'family_space');
$$;

create function public.profile_posts(
  p_target uuid,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 20
) returns table (
  id uuid,
  author_id uuid,
  text text,
  source_kind public.post_source_kind,
  source_group_id uuid,
  source_space_id uuid,
  location_tag text,
  quoted_post_id uuid,
  created_at timestamptz,
  published_at timestamptz,
  audiences jsonb,
  media jsonb
) language sql stable security invoker set search_path = '' as $$
  select
    p.id, p.author_id, p.text, p.source_kind, p.source_group_id, p.source_space_id,
    p.location_tag, p.quoted_post_id, p.created_at, p.published_at,
    coalesce((
      select jsonb_agg(
        jsonb_build_object('kind', a.kind, 'group_id', a.group_id, 'space_id', a.space_id)
        order by a.position, a.created_at
      )
      from public.post_audiences a where a.post_id = p.id
    ), '[]'::jsonb),
    public.post_media_json(p.id)
  from public.posts p
  where p.author_id = p_target
    and visibility.profile_visible(p_target)
    and visibility.is_profile_post(p)
    and (p_before is null or (p.published_at, p.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by p.published_at desc, p.id desc
  limit least(coalesce(p_limit, 20), 50);
$$;

-- Mirror of canAppearInProfileGrid: the tile is the post's first media item
-- the caller may see (is_filtered false: the original, not a redacted copy).
create function public.profile_grid(
  p_target uuid,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
) returns table (post_id uuid, media_id uuid, storage_path text, published_at timestamptz)
  language sql stable security invoker set search_path = '' as $$
  select p.id, m.id, m.storage_path, p.published_at
  from public.posts p
  cross join lateral (
    select mv.id, mv.storage_path
      from public.media_items_visible mv
     where mv.post_id = p.id and not mv.is_filtered and mv.storage_path is not null
     order by mv.created_at, mv.id
     limit 1
  ) m
  where p.author_id = p_target
    and visibility.profile_visible(p_target)
    and visibility.is_profile_post(p)
    and (p_before is null or (p.published_at, p.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by p.published_at desc, p.id desc
  limit least(coalesce(p_limit, 30), 60);
$$;

-- --- saved posts -------------------------------------------------------------------
-- The caller's own saves whose post they can still see; a post that became
-- invisible (author blocked or banned, content removed) drops out silently.
create function public.saved_posts(
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 20
) returns table (
  id uuid,
  author_id uuid,
  text text,
  source_kind public.post_source_kind,
  source_group_id uuid,
  source_space_id uuid,
  location_tag text,
  quoted_post_id uuid,
  created_at timestamptz,
  published_at timestamptz,
  audiences jsonb,
  media jsonb,
  saved_at timestamptz
) language sql stable security invoker set search_path = '' as $$
  select
    p.id, p.author_id, p.text, p.source_kind, p.source_group_id, p.source_space_id,
    p.location_tag, p.quoted_post_id, p.created_at, p.published_at,
    coalesce((
      select jsonb_agg(
        jsonb_build_object('kind', a.kind, 'group_id', a.group_id, 'space_id', a.space_id)
        order by a.position, a.created_at
      )
      from public.post_audiences a where a.post_id = p.id
    ), '[]'::jsonb),
    public.post_media_json(p.id),
    s.created_at
  from public.post_saves s
  join public.posts p on p.id = s.post_id
  where s.user_id = auth.uid()
    and p.status = 'published'
    and (p_before is null or (s.created_at, s.post_id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by s.created_at desc, s.post_id desc
  limit least(coalesce(p_limit, 20), 50);
$$;

-- The personal-area number: the caller's saves whose post they can still see
-- (the same posts RLS as saved_posts), so it always matches the list.
create function public.my_saved_count()
  returns integer language sql stable security invoker set search_path = '' as $$
  select count(*)::int
    from public.post_saves s
    join public.posts p on p.id = s.post_id
   where s.user_id = auth.uid() and p.status = 'published';
$$;

-- --- my follow lists ---------------------------------------------------------------
-- Mirror of canViewFollowList: no target parameter exists, so nobody can ask
-- for another user's list. Joined to profiles_visible, so blocked, banned and
-- deleted people drop out and a filtered avatar is withheld.
create function public.my_follow_list(
  p_kind text,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
) returns table (
  user_id uuid,
  display_name text,
  bio text,
  avatar_media_id uuid,
  avatar_filtered boolean,
  avatar_preset text,
  followed_at timestamptz
) language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_kind is null or p_kind not in ('following', 'followers') then
    raise exception 'my_follow_list: unknown kind %', p_kind using errcode = '22023';
  end if;
  return query
  select pv.id, pv.display_name, pv.bio, pv.avatar_media_id, pv.avatar_filtered, pv.avatar_preset, e.created_at
    from (
      select case when p_kind = 'following' then f.followed_id else f.follower_id end as uid, f.created_at
        from public.follows f
       where (p_kind = 'following' and f.follower_id = auth.uid())
          or (p_kind = 'followers' and f.followed_id = auth.uid())
    ) e
    join public.profiles_visible pv on pv.id = e.uid
   where p_before is null or (e.created_at, e.uid) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
   order by e.created_at desc, e.uid desc
   limit least(coalesce(p_limit, 30), 100);
end;
$$;

-- --- counts --------------------------------------------------------------------------
-- An edge counts when its other end is neither banned nor deleted. Not
-- client-callable (grants below).
create function visibility.counted_account(target uuid)
  returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = target and p.account_status not in ('banned', 'deleted')
  );
$$;

-- 20261122100360_hardening_followups.sql bodies; NULL for a profile the caller
-- cannot see, and deleted accounts no longer count. create or replace keeps
-- the 20261122100350 grants.
create or replace function public.follower_count(target uuid)
  returns integer language sql stable security definer set search_path = '' as $$
  select case
    when not visibility.viewer_reads_app() then 0
    when visibility.profile_visible(target) then (
      select count(*)::int from public.follows f
       where f.followed_id = target and visibility.counted_account(f.follower_id)
    )
  end;
$$;

create or replace function public.following_count(target uuid)
  returns integer language sql stable security definer set search_path = '' as $$
  select case
    when not visibility.viewer_reads_app() then 0
    when visibility.profile_visible(target) then (
      select count(*)::int from public.follows f
       where f.follower_id = target and visibility.counted_account(f.followed_id)
    )
  end;
$$;

-- Mirror of countsGroupMembership: others count public and private-visible
-- groups only, so a hidden group never leaks, not even as a number.
create function public.group_count(target uuid)
  returns integer language sql stable security definer set search_path = '' as $$
  select case when visibility.profile_visible(target) then (
    select count(*)::int
      from public.group_members m join public.groups g on g.id = m.group_id
     where m.user_id = target
       and (target = auth.uid() or g.visibility in ('public', 'private_visible'))
  ) end;
$$;

-- --- the profile header ------------------------------------------------------------
-- One row. state 'unavailable' (no profile, deleted, banned, a block either
-- way: one identical state, 07 §7.2) leaves every other column NULL.
create function public.profile_card(p_target uuid)
  returns table (
    state text,
    id uuid,
    display_name text,
    bio text,
    member_since timestamptz,
    avatar_media_id uuid,
    avatar_filtered boolean,
    avatar_preset text,
    follower_count integer,
    following_count integer,
    group_count integer,
    is_self boolean,
    viewer_follows boolean,
    can_follow boolean
  ) language sql stable security invoker set search_path = '' as $$
  select
    case when pv.id is null then 'unavailable' else 'visible' end,
    pv.id, pv.display_name, pv.bio, pv.created_at,
    pv.avatar_media_id, pv.avatar_filtered, pv.avatar_preset,
    case when pv.id is not null then public.follower_count(pv.id) end,
    case when pv.id is not null then public.following_count(pv.id) end,
    case when pv.id is not null then public.group_count(pv.id) end,
    case when pv.id is not null then pv.id = auth.uid() end,
    case when pv.id is not null then visibility.viewer_follows(pv.id) end,
    case when pv.id is not null then visibility.can_follow(pv.id) end
  from (select 1) one
  left join public.profiles_visible pv on pv.id = p_target and visibility.profile_visible(pv.id);
$$;

-- --- grants -------------------------------------------------------------------------
revoke all on function
  visibility.is_profile_post(public.posts),
  visibility.counted_account(uuid),
  public.profile_posts(uuid, timestamptz, uuid, integer),
  public.profile_grid(uuid, timestamptz, uuid, integer),
  public.saved_posts(timestamptz, uuid, integer),
  public.my_saved_count(),
  public.my_follow_list(text, timestamptz, uuid, integer),
  public.group_count(uuid),
  public.profile_card(uuid)
  from public, anon;
-- counted_account answers about any id (banned / deleted), like is_banned, so
-- no client role may call it (20261122100350 L2); the counts run as owner.
revoke all on function visibility.counted_account(uuid) from authenticated;
grant execute on function
  visibility.is_profile_post(public.posts),
  public.profile_posts(uuid, timestamptz, uuid, integer),
  public.profile_grid(uuid, timestamptz, uuid, integer),
  public.saved_posts(timestamptz, uuid, integer),
  public.my_saved_count(),
  public.my_follow_list(text, timestamptz, uuid, integer),
  public.group_count(uuid),
  public.profile_card(uuid)
  to authenticated, service_role;
