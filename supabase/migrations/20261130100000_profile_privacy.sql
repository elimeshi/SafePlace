-- ============================================================================
-- Phase 5a — migration A: profile privacy
--
-- Spec: docs/plans/phase-5a-personal-area.md §2 decision 12, §4.1; ADR 0026.
--
-- 1. Column privileges. Until now every signed-in user could read every
--    column of every visible profile, including declared gender and the
--    privacy settings. Now a client reads only the public columns of
--    `profiles`; the owner reads their own row through public.my_profile().
--    Rules that need another user's gender or settings read them inside
--    SECURITY DEFINER functions. RLS policies are unchanged; the column grants
--    sit on top of them. Writes: only the columns the owner may edit;
--    gender, the gender-change columns, show_*, account_status and
--    suspended_until are never client-writable.
-- 2. profiles_visible is SECURITY INVOKER, so it can no longer read gender:
--    it serves the caller's own gender through visibility.viewer_gender()
--    and NULL for everyone else, and adds avatar_preset.
-- 3. follow_suggestions was SECURITY INVOKER and passed a whole profiles row
--    to visibility.can_suggest_user, which needs every column: it becomes
--    SECURITY DEFINER with its RLS predicates made explicit. Same candidates,
--    same rule.
-- 4. avatar_preset (12 code-drawn presets, app assets: no pipeline), at most
--    one of photo and preset, display name 2–30 characters, bio up to 300.
-- 5. profiles_account_guard (20261122100350 L6 body): avatar_preset is a
--    profile edit too (a suspended user cannot change it), and the avatar must
--    be the owner's own PROFILE media, not one of their post images (the
--    avatar-replace trigger deletes the previous avatar's row, so it must
--    never point at a post's media).
-- ============================================================================

-- --- 4. columns and checks ---------------------------------------------------
alter table public.profiles add column avatar_preset text;
alter table public.profiles
  add constraint profiles_avatar_preset_check check (
    avatar_preset in ('p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p09', 'p10', 'p11', 'p12')
  ),
  add constraint profiles_one_avatar check (num_nonnulls(avatar_media_id, avatar_preset) <= 1);

-- NOT VALID then VALIDATE: the scan runs without blocking writes, and an
-- existing violating row fails the migration loudly. The signup fallback name
-- 'New member' (10 characters) passes.
alter table public.profiles
  add constraint profiles_display_name_length check (char_length(display_name) between 2 and 30) not valid,
  add constraint profiles_bio_length check (char_length(bio) <= 300) not valid;
alter table public.profiles validate constraint profiles_display_name_length;
alter table public.profiles validate constraint profiles_bio_length;

-- --- 1. column privileges --------------------------------------------------------
-- anon has no profiles policy (sees nothing); on hosted Supabase it still holds
-- the platform's default table grants, so close them too.
revoke all on public.profiles from anon;
revoke select, update on public.profiles from authenticated;
grant select (id, display_name, bio, avatar_media_id, avatar_preset, created_at, account_status)
  on public.profiles to authenticated;
grant update (display_name, bio, avatar_media_id, avatar_preset,
              default_post_exposure, who_can_follow, discoverable_in_search)
  on public.profiles to authenticated;

-- The caller's own declared gender. Mirror of canViewProfileGender (owner only).
create function visibility.viewer_gender()
  returns public.gender language sql stable security definer set search_path = '' as $$
  select p.gender from public.profiles p where p.id = auth.uid() and visibility.viewer_reads_app();
$$;

-- The owner's own row, every column they need. Empty for a banned or staff
-- caller (they read the app through nothing but their restriction state).
create function public.my_profile()
  returns table (
    id uuid,
    display_name text,
    bio text,
    avatar_media_id uuid,
    avatar_preset text,
    gender public.gender,
    default_post_exposure public.exposure_kind,
    who_can_follow public.who_can_follow,
    discoverable_in_search public.discoverable_in_search,
    account_status public.account_status,
    suspended_until timestamptz,
    created_at timestamptz
  ) language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.bio, p.avatar_media_id, p.avatar_preset, p.gender,
         p.default_post_exposure, p.who_can_follow, p.discoverable_in_search,
         p.account_status, p.suspended_until, p.created_at
    from public.profiles p
   where p.id = auth.uid() and visibility.viewer_reads_app();
$$;

-- --- 2. profiles_visible ---------------------------------------------------------
-- 20260711000004_visibility_views.sql body; gender for the caller's own row
-- only; avatar_preset appended (create or replace keeps the column order).
create or replace view public.profiles_visible with (security_invoker = on) as
select
  p.id,
  p.display_name,
  p.bio,
  case when p.id = auth.uid() then visibility.viewer_gender() end as gender,
  p.account_status,
  p.created_at,
  case when av.ok then p.avatar_media_id else null end as avatar_media_id,
  not av.ok as avatar_filtered,
  p.avatar_preset
from public.profiles p
cross join lateral (select visibility.avatar_permitted(p.avatar_media_id) as ok) av;

-- --- 3. follow_suggestions ---------------------------------------------------------
-- 20261020120100_feed_read_paths.sql body, now SECURITY DEFINER so it can pass
-- the whole profile row (gender, discoverability) to can_suggest_user. An
-- id-taking wrapper granted to clients would have been a gender oracle (turn
-- on search separation, ask about any id). RLS no longer applies inside, so
-- the predicates its policies applied are explicit: post_visible on every
-- candidate post (it carries viewer_reads_app), comment_visible on the
-- caller's comments; can_suggest_user covers blocks, and account_status =
-- 'active' covers banned and deleted profiles. The avatar still goes through
-- avatar_permitted, which reads the caller from auth.uid().
create or replace function public.follow_suggestions(p_seed text, p_limit integer default 10)
  returns table (
    user_id uuid,
    display_name text,
    avatar_media_id uuid,
    reason text,
    sort_key text
  ) language sql stable security definer set search_path = '' as $$
  with candidates as (
    select p.author_id as uid, true as engaged
    from public.post_likes l join public.posts p on p.id = l.post_id
    where l.user_id = auth.uid() and visibility.post_visible(p)
    union all
    select p.author_id, true
    from public.comments c join public.posts p on p.id = c.post_id
    where c.author_id = auth.uid() and visibility.comment_visible(c)
    union all
    select p.author_id, false
    from public.posts p
    where p.status = 'published'
      and p.source_kind = 'profile'
      and p.published_at > now() - interval '30 days'
      and exists (select 1 from public.post_audiences a where a.post_id = p.id and a.kind = 'public')
      and visibility.post_visible(p)
  ), per_user as (
    select uid, bool_or(engaged) as engaged from candidates group by uid
  )
  select
    pr.id,
    pr.display_name,
    case when visibility.avatar_permitted(pr.avatar_media_id) then pr.avatar_media_id end,
    case when u.engaged then 'engaged' else 'active_poster' end,
    md5(p_seed || pr.id::text)
  from per_user u
  join public.profiles pr on pr.id = u.uid
  where visibility.can_suggest_user(pr)
    and pr.account_status = 'active'
  order by md5(p_seed || pr.id::text), pr.id
  limit least(coalesce(p_limit, 10), 30);
$$;

-- --- 5. profiles_account_guard -------------------------------------------------------
create or replace function public.profiles_account_guard()
  returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;  -- service_role, or SECURITY DEFINER code (console RPCs)
  end if;
  if new.account_status is distinct from old.account_status
     or new.suspended_until is distinct from old.suspended_until then
    raise exception 'account state is not client-writable' using errcode = '42501';
  end if;
  if (new.display_name, new.bio, new.avatar_media_id, new.avatar_preset)
       is distinct from (old.display_name, old.bio, old.avatar_media_id, old.avatar_preset)
     and not visibility.account_write_allowed('profile_edit') then
    raise exception 'account restricted: profile_edit' using errcode = '42501';
  end if;
  if new.avatar_media_id is distinct from old.avatar_media_id
     and new.avatar_media_id is not null
     and not exists (
       select 1 from public.media_items m
        where m.id = new.avatar_media_id and m.uploader_id = new.id and m.profile_id = new.id
     ) then
    raise exception 'avatar must be the owner''s own media' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- --- grants ----------------------------------------------------------------------------
revoke all on function
  visibility.viewer_gender(),
  public.my_profile()
  from public, anon;
grant execute on function
  visibility.viewer_gender(),
  public.my_profile()
  to authenticated, service_role;
