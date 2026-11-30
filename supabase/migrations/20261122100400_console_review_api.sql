-- ============================================================================
-- Phase 8a — console review API (the review area's RPCs)
--
-- Spec: docs/plans/phase-8-admin-portal.md §3.3, §4.2 (review block), §4.5;
-- ADRs 0021 (console schema, media lock), 0022 (tasks vs cases), 0025 (dedupe
-- propagation).
--
-- Staff reach data only through the functions below, in an exposed `console`
-- schema that holds functions only. No staff role gets a table grant: every
-- function is SECURITY DEFINER, starts with staff.require(...), writes one
-- moderation.audit_log row, and returns rows shaped for one screen.
--
-- Review gate: reviewer and up; an admin or senior admin also needs a
-- staff.review_entries row for the CURRENT JWT session (the "possibly improper
-- media" warning, plan §2 fork 1), written by console.review_enter().
--
-- Media access is the claim, not the blur. A task is claimed for
-- moderation_config.claim_minutes; the claim is derived from claimed_until
-- (claimable when null or past), so no sweeper runs. Reviewers never see a
-- storage path or a signed URL (ADR 0021 amendment 2026-11-28): the path
-- starts with the uploader's id, and a signed URL is a bearer link of any
-- lifetime. The holder of an active claim gets a 60-second ticket instead,
-- which the pipeline service's media proxy redeems (service role) while that
-- claim is still active, and streams the bytes with no-store.
--
-- Tasks are per media item, but the reviewer works per parent content (lab
-- rTaskMulti: "image 2 of 3", one decision per image). The list shows one row
-- per post / comment / message (a profile photo is its own group), and a
-- claim takes every sibling task the caller may take, with one expiry.
-- Position in a group is upload order (created_at, id): media rows carry no
-- position of their own.
--
-- Two pairs of eyes (fork 7), at claim and at decide; the SHA-256 set (the item
-- and its identical copies) counts as one image. A reviewer who decided any
-- copy is refused (a) every classification appeal in the set, and (b) every
-- task in the set once an appeal was filed in it after their decision, pending
-- or decided, so they can neither take the appeal nor undo its outcome
-- through a copy. Mirror of canDecideReviewTask (priorDeciders).
--
-- Decide (§3.3, fork 19): the verdict is written to the item and to every
-- SHA-256-identical copy, one media_decisions row each (copies carry
-- propagated_from), and closes the copies' open tasks. Open classification
-- appeals are never closed by propagation: they wait for their own, different
-- reviewer. A `removed` copy is left as it is, except when the decided task is
-- the appeal of a removed item (the overturn path), and a removed item itself
-- changes only through that appeal. A prohibited verdict removes every copy
-- and opens a
-- `prohibited_media` conduct case for this task's uploader only, and only when
-- the item was not already removed (an upheld appeal opens no second case).
--
-- A private message's text, and the reporter's note on one (it may quote the
-- message), are withheld from reviewers until Eli rules (fork 10 covered post
-- and comment text only); mirror of reviewerTaskView.
--
-- Changes in one task are made under one ordered lock of the whole sibling set
-- (claim) or SHA-256 set (decide: media rows, then their tasks), so two
-- reviewers working on overlapping sets serialise instead of deadlocking.
--
-- console.me() is the console's session probe. It deliberately skips
-- staff.require: the login flow calls it at aal1 to route to the MFA step and
-- for a deactivated member to show the "deactivated" screen. It reads only
-- the caller's own membership and writes no audit row.
-- ============================================================================

create schema console;
revoke all on schema console from public;
grant usage on schema console to authenticated;

-- --- private helpers (not callable by any client role) -------------------------

-- The caller acknowledged the review-area warning in this JWT session.
create function staff.review_entered()
  returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from staff.review_entries e
     where e.user_id = auth.uid()
       and e.session_id = auth.jwt() ->> 'session_id'
  );
$$;

-- Call after staff.require('reviewer'): an admin also needs this session's entry.
create function staff.require_review_entry()
  returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if staff.current_role() = 'reviewer' or staff.review_entered() then
    return;
  end if;
  raise exception 'review area not entered in this session' using errcode = '42501';
end;
$$;

-- Every media item of the same parent content, in upload order. A profile
-- photo is its own parent.
create function moderation.media_siblings(p_media_item_id uuid)
  returns table (media_item_id uuid, pos integer)
  language sql stable set search_path = '' as $$
  select s.id, (row_number() over (order by s.created_at, s.id))::int
    from public.media_items m
    join public.media_items s
      on s.post_id = m.post_id or s.comment_id = m.comment_id or s.message_id = m.message_id or s.id = m.id
   where m.id = p_media_item_id;
$$;

-- Where the media was posted, and the text around it (plan §2 fork 10).
-- A post's label is its source: a group or a Family Space, else the first
-- audience the author picked (post_audiences.position), as the app labels it.
-- Only a group carries a name; a Family Space or message never does.
create function moderation.review_context(p_media_item_id uuid)
  returns table (context_kind text, body text, group_name text, parent_id uuid, media_count integer)
  language sql stable set search_path = '' as $$
  select case
           when m.message_id is not null then 'message'
           when m.comment_id is not null then 'comment'
           when m.profile_id is not null then 'profile'
           when p.source_kind = 'group' then 'group'
           when p.source_kind = 'family_space' then 'family'
           when a.kind = 'family_space' then 'family'
           when a.kind = 'group' then 'group'
           when a.kind = 'followers_only' then 'followers'
           else 'public'
         end,
         -- No message text (see header); a profile photo has none.
         nullif(case
                  when m.comment_id is not null then c.text
                  when m.post_id is not null then p.text
                end, ''),
         case
           when m.post_id is null then null
           when p.source_kind = 'group' then sg.name
           when p.source_kind = 'profile' and a.kind = 'group' then ag.name
         end,
         coalesce(m.post_id, m.comment_id, m.message_id, m.id),
         (select count(*)::int from moderation.media_siblings(m.id))
    from public.media_items m
    left join public.posts p on p.id = m.post_id
    left join public.comments c on c.id = m.comment_id
    left join lateral (
      select pa.kind, pa.group_id from public.post_audiences pa
       where pa.post_id = p.id order by pa.position limit 1
    ) a on true
    left join public.groups sg on sg.id = p.source_group_id
    left join public.groups ag on ag.id = a.group_id
   where m.id = p_media_item_id;
$$;

-- The item and its SHA-256-identical copies.
create function moderation.media_sha_set(p_media_item_id uuid)
  returns setof uuid language sql stable set search_path = '' as $$
  select s.id
    from public.media_items m
    join public.media_items s
      on s.id = m.id or (m.content_sha256 is not null and s.content_sha256 = m.content_sha256)
   where m.id = p_media_item_id;
$$;

-- Two pairs of eyes over the SHA-256 set (see header). AI decisions and
-- reports nobody appealed: any reviewer may decide.
create function moderation.review_is_prior_decider(p_task moderation.review_queue)
  returns boolean language sql stable set search_path = '' as $$
  with mine as (
    select min(d.created_at) as first_at
      from moderation.media_decisions d
     where d.reviewer_id = auth.uid()
       and d.media_item_id in (select moderation.media_sha_set(p_task.media_item_id))
  )
  select mine.first_at is not null
     and (p_task.reason = 'ai_classification_appeal'
          or exists (select 1 from moderation.classification_appeals a
                      where a.media_item_id in (select moderation.media_sha_set(p_task.media_item_id))
                        and a.created_at > mine.first_at))
    from mine;
$$;

-- The task row, locked, when the caller holds its active claim.
create function moderation.review_claimed_task(p_task_id uuid)
  returns moderation.review_queue language plpgsql set search_path = '' as $$
declare
  q moderation.review_queue;
begin
  select * into q from moderation.review_queue where id = p_task_id for update;
  if not found then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  if q.status = 'resolved' then
    raise exception 'task already resolved' using errcode = '55000';
  end if;
  if q.claimed_by is distinct from auth.uid() or q.claimed_until is null or q.claimed_until <= now() then
    raise exception 'no active claim on this task' using errcode = '42501';
  end if;
  return q;
end;
$$;

create function moderation.levels_json(m public.media_items)
  returns jsonb language sql immutable set search_path = '' as $$
  select case when m.sex_level is null then null else jsonb_build_object(
    'sex', m.sex_level, 'violence', m.violence_level,
    'religion', m.religion_level, 'addictions', m.addictions_level) end;
$$;

revoke all on function
  staff.review_entered(),
  staff.require_review_entry(),
  moderation.media_siblings(uuid),
  moderation.media_sha_set(uuid),
  moderation.review_context(uuid),
  moderation.review_is_prior_decider(moderation.review_queue),
  moderation.review_claimed_task(uuid),
  moderation.levels_json(public.media_items)
  from public, anon, authenticated;

-- --- session probe -------------------------------------------------------------------
create function console.me()
  returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'role', m.role,
           'active', coalesce(m.active, false),
           'aal', auth.jwt() ->> 'aal',
           'review_entered', m.user_id is not null and staff.review_entered()
         )
         || case when m.display_name is null then '{}'::jsonb
                 else jsonb_build_object('display_name', m.display_name) end
    from (select auth.uid() as uid) me
    left join staff.members m on m.user_id = me.uid;
$$;

-- --- review entry (admins) ---------------------------------------------------------
create function console.review_enter()
  returns void language plpgsql security definer set search_path = '' as $$
declare
  v_session text := auth.jwt() ->> 'session_id';
begin
  perform staff.require('admin');
  if v_session is null then
    raise exception 'no session id in the JWT' using errcode = '22023';
  end if;
  insert into staff.review_entries (user_id, session_id) values (auth.uid(), v_session)
    on conflict do nothing;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.enter', 'session', v_session, null, null);
end;
$$;

-- --- list (no text, no media) ----------------------------------------------------------
-- One row per parent content. `id` is its lowest-position open task (the one
-- to claim); the rest describes the whole group, so an urgent task on image 3
-- is not hidden behind image 1: lane, reason and report_category come from the
-- most urgent task, sla_due_at is the earliest deadline, is_appeal / stuck /
-- claimed / claimed_by_me hold when any task does. media_open counts the
-- group's open tasks. Per caller, tasks they skipped and tasks two pairs of
-- eyes keeps from them are left out before grouping (they could not claim
-- either). Urgent first, then by deadline.
create function console.review_list(p_lane moderation.lane default null, p_include_stuck boolean default true)
  returns table (
    id uuid, lane moderation.lane, reason moderation.review_reason, created_at timestamptz,
    sla_due_at timestamptz, context_kind text, media_count integer, media_open integer, report_category text,
    is_appeal boolean, stuck boolean, skip_count integer,
    claimed boolean, claimed_by_me boolean, claimed_until timestamptz
  )
  language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_count integer;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();

  return query
  with v as (
    select q.id as t_id, q.lane as t_lane, q.reason as t_reason, q.created_at as t_created,
           q.sla_due_at as t_sla, q.report_category as t_category, q.stuck as t_stuck,
           q.skip_count as t_skips, q.claimed_by as t_by, q.claimed_until as t_until,
           ctx.context_kind as t_context, ctx.media_count as t_media, ctx.parent_id as t_parent,
           (select s.pos from moderation.media_siblings(q.media_item_id) s
             where s.media_item_id = q.media_item_id) as t_pos
      from moderation.review_queue q
     cross join lateral moderation.review_context(q.media_item_id) ctx
     where q.status <> 'resolved'
       and (p_lane is null or q.lane = p_lane)
       and (p_include_stuck or not q.stuck)
       and not exists (select 1 from moderation.review_skips s where s.task_id = q.id and s.reviewer_id = auth.uid())
       and not moderation.review_is_prior_decider(q)
  )
  select g.* from (
  select (array_agg(v.t_id order by v.t_pos, v.t_sla, v.t_id))[1] as g_id,
         (array_agg(v.t_lane order by v.t_lane = 'urgent' desc, v.t_sla, v.t_id))[1] as g_lane,
         (array_agg(v.t_reason order by v.t_lane = 'urgent' desc, v.t_sla, v.t_id))[1],
         min(v.t_created), min(v.t_sla) as g_sla, min(v.t_context), max(v.t_media), count(*)::int,
         (array_agg(v.t_category order by v.t_lane = 'urgent' desc, v.t_sla, v.t_id))[1],
         bool_or(v.t_reason = 'ai_classification_appeal'), bool_or(v.t_stuck), max(v.t_skips),
         bool_or(coalesce(v.t_until > now(), false)),
         bool_or(coalesce(v.t_by = auth.uid() and v.t_until > now(), false)),
         max(v.t_until) filter (where v.t_by = auth.uid() and v.t_until > now())
    from v
   group by v.t_parent
  ) g
   order by g.g_lane = 'urgent' desc, g.g_sla, g.g_id;

  get diagnostics v_count = row_count;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.list', null, null,
                           jsonb_build_object('lane', p_lane, 'include_stuck', p_include_stuck, 'rows', v_count), null);
end;
$$;

-- --- claim / release -----------------------------------------------------------------------
create function console.review_claim(p_task_id uuid)
  returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  q moderation.review_queue;
  v_until timestamptz;
  v_siblings integer;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();

  -- One ordered lock over the whole sibling set before any check or change.
  perform 1 from moderation.review_queue t
   where t.media_item_id in (
           select s.media_item_id from moderation.media_siblings(
             (select r.media_item_id from moderation.review_queue r where r.id = p_task_id)) s)
   order by t.id
     for update;
  select * into q from moderation.review_queue where id = p_task_id for update;
  if not found or q.media_item_id is null then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
  if q.status = 'resolved' then
    raise exception 'task already resolved' using errcode = '55000';
  end if;
  if q.claimed_until > now() and q.claimed_by is distinct from auth.uid() then
    raise exception 'task is claimed by someone else' using errcode = '55P03';
  end if;
  if exists (select 1 from moderation.review_skips s where s.task_id = q.id and s.reviewer_id = auth.uid()) then
    raise exception 'you skipped this task' using errcode = '42501';
  end if;
  if moderation.review_is_prior_decider(q) then
    raise exception 'two pairs of eyes: this image needs a different reviewer' using errcode = '42501';
  end if;

  v_until := now() + make_interval(mins => (select c.claim_minutes from moderation.moderation_config c));
  update moderation.review_queue
     set claimed_by = auth.uid(), claimed_until = v_until, status = 'in_review'
   where id = q.id;
  -- The other open tasks of the same parent that the caller may take.
  update moderation.review_queue t
     set claimed_by = auth.uid(), claimed_until = v_until, status = 'in_review'
   where t.id <> q.id
     and t.status <> 'resolved'
     and t.media_item_id in (select s.media_item_id from moderation.media_siblings(q.media_item_id) s)
     and (t.claimed_until is null or t.claimed_until <= now() or t.claimed_by = auth.uid())
     and not exists (select 1 from moderation.review_skips k where k.task_id = t.id and k.reviewer_id = auth.uid())
     and not moderation.review_is_prior_decider(t);
  get diagnostics v_siblings = row_count;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.claim', 'review_task', q.id::text,
                           jsonb_build_object('claimed_until', v_until, 'siblings', v_siblings), null);
  return v_until;
end;
$$;

-- The holder may release, expired or not; the caller's sibling claims go too.
create function console.review_release(p_task_id uuid)
  returns void language plpgsql security definer set search_path = '' as $$
declare
  v_media uuid;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();

  update moderation.review_queue
     set claimed_by = null, claimed_until = null, status = 'pending'
   where id = p_task_id and status <> 'resolved' and claimed_by = auth.uid()
  returning media_item_id into v_media;
  if not found then
    raise exception 'no claim on this task' using errcode = '42501';
  end if;
  update moderation.review_queue t
     set claimed_by = null, claimed_until = null, status = 'pending'
   where t.status <> 'resolved' and t.claimed_by = auth.uid()
     and t.media_item_id in (select s.media_item_id from moderation.media_siblings(v_media) s);
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.release', 'review_task', p_task_id::text, null, null);
end;
$$;

-- --- the item view (mirror of reviewerTaskView) ----------------------------------------------
-- The ReviewerTaskView keys, camelCase as in visibility-policy, built field by
-- field so no identity column can leak; plus lane, SLA, claim and the media
-- ids (never a path). aiLevels only in mode `shown`.
-- siblings: every media item of the parent in position order, with state
-- `mine` (the caller holds an open task on it; taskId set), `claimable` (an
-- open task nobody holds that the caller may take, e.g. a report that arrived
-- after the claim; taskId set so the client can claim it; review_claim on any
-- held task picks it up too), `unavailable`
-- (open, but held by someone else, skipped by the caller or barred by two
-- pairs of eyes) or `decided` (nothing open on it).
create function console.review_get(p_task_id uuid)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q moderation.review_queue;
  ctx record;
  v_mode text := (select c.ai_answer_mode from moderation.moderation_config c);
  v_view jsonb;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();
  q := moderation.review_claimed_task(p_task_id);

  select * into ctx from moderation.review_context(q.media_item_id);
  v_view := jsonb_build_object(
    'id', q.id,
    'reason', q.reason,
    'contextKind', ctx.context_kind,
    'text', case when ctx.context_kind = 'message' then null else ctx.body end,
    'groupName', case when ctx.context_kind in ('family', 'message') then null else ctx.group_name end,
    'uploaderLabel', 'A',
    'reporterLabel', case when q.reporter_id is null then null else 'B' end,
    'reportCategory', q.report_category,
    'reporterNote', case when ctx.context_kind = 'message' then null else q.reporter_note end,
    'uploaderNote', (select a.note from moderation.classification_appeals a where a.review_queue_id = q.id limit 1),
    'lane', q.lane,
    'slaDueAt', q.sla_due_at,
    'claimedUntil', q.claimed_until,
    'isAppeal', q.reason = 'ai_classification_appeal',
    'stuck', q.stuck,
    'media', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'contentType', m.content_type)), '[]'::jsonb)
                from public.media_items m where m.id = q.media_item_id),
    'siblings', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'taskId', coalesce(mine.id, cl.id), 'mediaId', s.media_item_id, 'position', s.pos,
               'state', case when mine.id is not null then 'mine'
                             when cl.id is not null then 'claimable'
                             when exists (select 1 from moderation.review_queue t
                                           where t.media_item_id = s.media_item_id and t.status <> 'resolved')
                             then 'unavailable' else 'decided' end
             ) order by s.pos), '[]'::jsonb)
        from moderation.media_siblings(q.media_item_id) s
        left join lateral (
          select t.id from moderation.review_queue t
           where t.media_item_id = s.media_item_id and t.status <> 'resolved'
             and t.claimed_by = auth.uid() and t.claimed_until > now()
           order by t.sla_due_at, t.id limit 1
        ) mine on true
        left join lateral (
          select t.id from moderation.review_queue t
           where mine.id is null
             and t.media_item_id = s.media_item_id and t.status <> 'resolved'
             and (t.claimed_until is null or t.claimed_until <= now())
             and not exists (select 1 from moderation.review_skips k
                              where k.task_id = t.id and k.reviewer_id = auth.uid())
             and not moderation.review_is_prior_decider(t)
           order by t.sla_due_at, t.id limit 1
        ) cl on true)
  );
  if v_mode = 'shown' then
    v_view := v_view || jsonb_build_object('aiLevels', q.ai_levels);
  end if;

  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.get', 'review_task', q.id::text, null, null);
  return v_view;
end;
$$;

-- --- media ticket and reveal telemetry ------------------------------------------------------------
-- One row per media open: a 60-second bearer ticket the media proxy redeems.
create table moderation.review_media_tickets (
  id uuid primary key default gen_random_uuid(),
  staff_user_id uuid not null references auth.users (id) on delete cascade,
  session_id text,
  task_id uuid not null references moderation.review_queue (id) on delete cascade,
  media_item_id uuid not null references public.media_items (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '60 seconds',
  created_at timestamptz not null default now()
);
create index idx_review_media_tickets_expiry on moderation.review_media_tickets (expires_at);
alter table moderation.review_media_tickets enable row level security;
revoke all on moderation.review_media_tickets from public, anon, authenticated;
grant select, delete on moderation.review_media_tickets to service_role;

-- p_media_item_id may be any media of the task's parent on which the caller
-- also holds an active claim (one image of a multi-image post at a time).
create function console.review_media_ticket(p_task_id uuid, p_media_item_id uuid)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare
  q moderation.review_queue;
  v_task uuid;
  v_ticket uuid;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();
  q := moderation.review_claimed_task(p_task_id);
  select t.id into v_task
    from moderation.review_queue t
   where t.media_item_id = p_media_item_id
     and t.media_item_id in (select s.media_item_id from moderation.media_siblings(q.media_item_id) s)
     and t.status <> 'resolved' and t.claimed_by = auth.uid() and t.claimed_until > now()
   order by t.id = q.id desc, t.id
   limit 1;
  if v_task is null then
    raise exception 'media not in your claim' using errcode = '42501';
  end if;

  delete from moderation.review_media_tickets where expires_at <= now(); -- opportunistic purge
  insert into moderation.review_media_tickets (staff_user_id, session_id, task_id, media_item_id)
  values (auth.uid(), auth.jwt() ->> 'session_id', v_task, p_media_item_id)
  returning id into v_ticket;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.media_open', 'review_task', v_task::text,
                           jsonb_build_object('media_item_id', p_media_item_id), null);
  return v_ticket;
end;
$$;

-- The media proxy's lookup (service role only). A row only while the ticket is
-- unexpired, its holder is still active staff (an admin also still has that
-- session's review entry) and still holds an active claim on the task;
-- otherwise nothing, with no reason given. Reusable until expiry, so an <img>
-- may refetch.
create function moderation.redeem_review_media_ticket(p_ticket uuid)
  returns table (storage_path text, content_type text)
  language sql stable set search_path = '' as $$
  select m.storage_path, m.content_type
    from moderation.review_media_tickets k
    join staff.members sm on sm.user_id = k.staff_user_id and sm.active
    join moderation.review_queue t on t.id = k.task_id
    join public.media_items m on m.id = k.media_item_id and m.id = t.media_item_id
   where k.id = p_ticket
     and k.expires_at > now()
     and t.status <> 'resolved'
     and t.claimed_by = k.staff_user_id
     and t.claimed_until > now()
     and (sm.role = 'reviewer'
          or exists (select 1 from staff.review_entries e
                      where e.user_id = k.staff_user_id and e.session_id = k.session_id));
$$;
revoke all on function moderation.redeem_review_media_ticket(uuid) from public, anon, authenticated;
grant execute on function moderation.redeem_review_media_ticket(uuid) to service_role;

-- Best-effort UI telemetry (the blur is a wellbeing measure, not access
-- control), but only from the holder of the task's active claim.
create function console.review_log_reveal(p_task_id uuid, p_media_item_id uuid, p_kind text)
  returns void language plpgsql security definer set search_path = '' as $$
declare
  q moderation.review_queue;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();
  q := moderation.review_claimed_task(p_task_id);
  if p_kind is null or p_kind not in ('reveal', 'colour') then
    raise exception 'kind must be reveal or colour' using errcode = '22023';
  end if;
  if q.media_item_id is distinct from p_media_item_id then
    raise exception 'media not in this task' using errcode = '42501';
  end if;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.' || p_kind, 'review_task', q.id::text,
                           jsonb_build_object('media_item_id', p_media_item_id), null);
end;
$$;

-- --- skip -------------------------------------------------------------------------------------------------
-- Returns to the pool, hidden from this reviewer; stuck after 2 skips (still claimable).
create function console.review_skip(p_task_id uuid, p_reason text)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare
  q moderation.review_queue;
  v_stuck boolean;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();
  q := moderation.review_claimed_task(p_task_id);
  if p_reason is null or p_reason not in ('need_other_opinion', 'personal_conflict', 'cannot_view') then
    raise exception 'invalid skip reason' using errcode = '22023';
  end if;

  insert into moderation.review_skips (task_id, reviewer_id, reason) values (q.id, auth.uid(), p_reason);
  update moderation.review_queue
     set skip_count = skip_count + 1, claimed_by = null, claimed_until = null, status = 'pending'
   where id = q.id
  returning stuck into v_stuck;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.skip', 'review_task', q.id::text,
                           jsonb_build_object('stuck', v_stuck), p_reason);
  return v_stuck;
end;
$$;

-- --- decide -----------------------------------------------------------------------------------------------
-- p_decision: {"levels":{"sex":0..2,"violence":0..2,"religion":0..2,"addictions":0..2}}
--          or {"prohibited":"sex"|"violence"|"religion"}.
-- Returns {decision_id, copies, ai_levels}; ai_levels is non-null only in mode
-- blind_then_feedback (in `shown` the reviewer already saw it).
create function console.review_decide(p_task_id uuid, p_decision jsonb)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q moderation.review_queue;
  v_levels jsonb;
  v_group text;
  v_cls public.media_classification;
  v_mode text := (select c.ai_answer_mode from moderation.moderation_config c);
  v_main uuid;
  v_main_prev public.media_items;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_set uuid[];
  v_overturn boolean;
  m public.media_items;
  k text;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();

  -- One ordered lock over the SHA-256 set: its media rows, then their tasks.
  select array_agg(x) into v_set from moderation.media_sha_set(
    (select r.media_item_id from moderation.review_queue r where r.id = p_task_id)) x;
  perform 1 from public.media_items mi where mi.id = any (v_set) order by mi.id for update;
  perform 1 from moderation.review_queue t
   where t.id = p_task_id or t.media_item_id = any (v_set) order by t.id for update;

  q := moderation.review_claimed_task(p_task_id);
  if q.media_item_id is null then
    raise exception 'task has no media' using errcode = 'P0002';
  end if;
  if moderation.review_is_prior_decider(q) then
    raise exception 'two pairs of eyes: this image needs a different reviewer' using errcode = '42501';
  end if;

  if jsonb_typeof(p_decision) = 'object' and p_decision ? 'levels' and not p_decision ? 'prohibited'
     and jsonb_typeof(p_decision -> 'levels') = 'object'
     and (select count(*) from jsonb_object_keys(p_decision -> 'levels')) = 4 then
    v_levels := p_decision -> 'levels';
    foreach k in array array['sex', 'violence', 'religion', 'addictions'] loop
      if jsonb_typeof(v_levels -> k) is distinct from 'number' or (v_levels ->> k) not in ('0', '1', '2') then
        raise exception 'levels must be 0, 1 or 2 for sex, violence, religion, addictions' using errcode = '22023';
      end if;
    end loop;
    v_cls := case when (v_levels ->> 'sex')::int >= 1 then 'contains_women' else 'general' end;
  elsif jsonb_typeof(p_decision) = 'object' and p_decision ? 'prohibited' and not p_decision ? 'levels'
        and (p_decision ->> 'prohibited') in ('sex', 'violence', 'religion') then
    v_group := p_decision ->> 'prohibited';
    v_cls := 'removed';
  else
    raise exception 'decision must be {levels:{...}} or {prohibited:group}' using errcode = '22023';
  end if;

  select mi.classification = 'removed' into v_overturn
    from public.media_items mi where mi.id = q.media_item_id;
  if v_overturn and q.reason <> 'ai_classification_appeal' then
    if v_group is null then
      raise exception 'removed media changes only through the uploader''s appeal' using errcode = '55000';
    end if;
    v_overturn := false;
  end if;

  -- The decided item first, then every SHA-256-identical copy (fork 19). A
  -- removed copy stays removed unless this is the appeal of a removed item.
  for m in
    select * from public.media_items mi
     where mi.id = q.media_item_id
        or (mi.id = any (v_set) and (mi.classification <> 'removed' or v_overturn))
     order by mi.id = q.media_item_id desc, mi.id
  loop
    insert into moderation.media_decisions (
      media_item_id, task_id, reviewer_id, levels, prohibited_group,
      previous_classification, previous_levels, propagated_from, ai_levels, ai_mode
    ) values (
      m.id, case when v_main is null then q.id end, auth.uid(), v_levels, v_group,
      m.classification, moderation.levels_json(m), v_main,
      case when v_main is null then q.ai_levels end, v_mode
    ) returning id into v_id;
    if v_main is null then
      v_main := v_id;
      v_main_prev := m;
    end if;
    v_ids := v_ids || m.id;

    -- A removed item keeps whatever levels it had (media_levels_match_lifecycle).
    update public.media_items
       set classification   = v_cls,
           classified_at    = now(),
           sex_level        = coalesce((v_levels ->> 'sex')::smallint, sex_level),
           violence_level   = coalesce((v_levels ->> 'violence')::smallint, violence_level),
           religion_level   = coalesce((v_levels ->> 'religion')::smallint, religion_level),
           addictions_level = coalesce((v_levels ->> 'addictions')::smallint, addictions_level)
     where id = m.id;
  end loop;

  -- This task, plus the open tasks of the item and its copies. Appeals stay
  -- open: each needs its own reviewer (two pairs of eyes).
  update moderation.review_queue t
     set status = 'resolved', resolved_at = now(),
         resolution = case when t.id = q.id then 'decided' else 'propagated' end
   where t.id = q.id
      or (t.status <> 'resolved' and t.reason <> 'ai_classification_appeal' and t.media_item_id = any (v_ids));

  update moderation.classification_appeals a
     set status = case
                    when v_main_prev.classification is distinct from v_cls
                      or (v_levels is not null and moderation.levels_json(v_main_prev) is distinct from v_levels)
                    then 'overturned' else 'upheld'
                  end::public.appeal_status
   where a.review_queue_id = q.id and a.status = 'pending';

  if v_group is not null and v_main_prev.classification <> 'removed' then
    insert into moderation.conduct_cases (kind, subject_user_id, post_id, comment_id, message_id, media_decision_id)
    values ('prohibited_media', v_main_prev.uploader_id, v_main_prev.post_id, v_main_prev.comment_id,
            v_main_prev.message_id, v_main);
  end if;

  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.decide', 'review_task', q.id::text,
                           jsonb_build_object('decision', p_decision, 'decision_id', v_main,
                                              'media_item_id', q.media_item_id, 'copies', cardinality(v_ids) - 1),
                           null);
  return jsonb_build_object(
    'decision_id', v_main,
    'copies', cardinality(v_ids) - 1,
    'ai_levels', case when v_mode = 'blind_then_feedback' then q.ai_levels end
  );
end;
$$;

-- --- own history (fork 23: reviewers see only their own) -------------------------------------
-- appeal_state: the latest classification appeal on the item filed after the
-- decision — pending, upheld, or changed (overturned).
create function console.review_my_history(p_limit integer default 50, p_before timestamptz default null)
  returns table (
    at timestamptz, kind text, task_id uuid, reason moderation.review_reason, context_kind text,
    levels jsonb, prohibited_group text, skip_reason text, copies integer, appeal_state text
  )
  language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_count integer;
begin
  perform staff.require('reviewer');
  perform staff.require_review_entry();

  return query
  select h.* from (
    select d.created_at, 'decision'::text, d.task_id, q.reason, ctx.context_kind,
           d.levels, d.prohibited_group, null::text,
           (select count(*)::int from moderation.media_decisions c where c.propagated_from = d.id),
           (select case a.status when 'overturned' then 'changed' else a.status::text end
              from moderation.classification_appeals a
             where a.media_item_id = d.media_item_id and a.created_at > d.created_at
             order by a.created_at desc limit 1)
      from moderation.media_decisions d
      left join moderation.review_queue q on q.id = d.task_id
      left join lateral moderation.review_context(d.media_item_id) ctx on true
     where d.reviewer_id = auth.uid() and d.propagated_from is null
    union all
    select s.created_at, 'skip', s.task_id, q.reason, ctx.context_kind,
           null, null, s.reason, null, null
      from moderation.review_skips s
      join moderation.review_queue q on q.id = s.task_id
      left join lateral moderation.review_context(q.media_item_id) ctx on true
     where s.reviewer_id = auth.uid()
  ) h (at, kind, task_id, reason, context_kind, levels, prohibited_group, skip_reason, copies, appeal_state)
   where p_before is null or h.at < p_before
   order by h.at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200);

  get diagnostics v_count = row_count;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.history', null, null,
                           jsonb_build_object('rows', v_count, 'before', p_before), null);
end;
$$;

revoke all on function
  console.me(),
  console.review_enter(),
  console.review_list(moderation.lane, boolean),
  console.review_claim(uuid),
  console.review_release(uuid),
  console.review_get(uuid),
  console.review_media_ticket(uuid, uuid),
  console.review_log_reveal(uuid, uuid, text),
  console.review_skip(uuid, text),
  console.review_decide(uuid, jsonb),
  console.review_my_history(integer, timestamptz)
  from public, anon;
grant execute on function
  console.me(),
  console.review_enter(),
  console.review_list(moderation.lane, boolean),
  console.review_claim(uuid),
  console.review_release(uuid),
  console.review_get(uuid),
  console.review_media_ticket(uuid, uuid),
  console.review_log_reveal(uuid, uuid, text),
  console.review_skip(uuid, text),
  console.review_decide(uuid, jsonb),
  console.review_my_history(integer, timestamptz)
  to authenticated;
