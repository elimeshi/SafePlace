-- ============================================================================
-- Phase 8a — console admin API, penalty appeals, restored-media review
--
-- Spec: docs/plans/phase-8-admin-portal.md §2 forks 2, 7, 15–17, 22–25, §3.4,
-- §3.5, §4.2 (admin and app-facing blocks), §4.4, §10 q1/q2/q9; ADRs 0022
-- (cases), 0023 (ladder, enforcement), 0024 (holds, authorities, audit log).
--
-- Admins judge people and never see media (fork 2). Every console function
-- here is SECURITY DEFINER, calls `perform staff.require('admin')` first
-- (legal_hold_release: senior_admin; audit_list: any staff role, scoped),
-- writes one moderation.audit_log row, and returns a purpose-shaped jsonb or
-- row set. Media appears only as chips {id, levels | null, removed} (mirror of
-- adminCaseView): never a storage path, never a thumbnail. The reporter is
-- reliability numbers only until case_reveal_reporter is called with a reason
-- (§10 q9). The user page shows numbers, never follower / membership / content
-- lists (invariant #5 holds for staff too), and lists only the cases where the
-- user is the SUBJECT: listing the cases they reported would reveal reporters
-- without the logged click.
--
-- Penalty state is derived from moderation_actions. A decision records an
-- action and then moderation.refresh_account_penalty recomputes the profile:
-- banned while a non-overturned permanent_ban action exists, suspended_until
-- = the latest end of a non-overturned suspension. An overturn therefore lifts
-- exactly what that action caused and leaves any other standing penalty.
--
-- Ladder (fork 15, mirror of ladderProposal): proposed = ladder[min(active
-- strikes, len-1)], active strikes = actions with strike_expires_at > now()
-- and appeal_status <> 'overturned'. Lower needs a reason; higher is refused;
-- a ladder permanent ban needs the subject's display name typed exactly.
--
-- Appeals (fork 7, mirror of canDecideAppeal): any admin, the original
-- decider included; a permanent ban needs a senior admin. Reduce keeps the
-- offense (the strike carries over) at a lower penalty counted from the
-- original decision time; the new action stands as the appeal outcome
-- (appeal_status 'upheld', not appealable again).
--
-- Restored media (lead decision after the security review): a removed item
-- restored by a classification appeal (old 'removed' → a level) never voids,
-- overturns or closes anything by itself — a reviewer (or an admin acting as
-- one) must not be able to lift a ban. A trigger on media_items instead puts
-- every standing action of that item's prohibited_media case in front of an
-- admin: a system-initiated penalty_appeal case (pattern.media_restored), or,
-- when an appeal is already pending, the flag on that appeal's case. Admins
-- then decide it with appeal_decide (a ban still needs a senior admin).
--
-- Reporter privacy: the other party in a transcript has no message id, and
-- user_search matches content ids only for content some case is about, so a
-- transcript cannot be turned into the reporter's identity without the
-- logged reveal. A false_report decision logs the reveal it implies.
-- The penalized user reads their action without its `reason` (an admin's
-- free text; kept in the audit row).
--
-- Concurrency: decisions lock the subject's profile row first, as their own
-- statement, so the later statements (ladder proposal, refresh) read the
-- state the previous decision committed.
--
-- Decisions need the caller's live take on the case (case_take, lock of
-- moderation_config.case_lock_minutes, derived from taken_until like review
-- claims). Error codes: 42501 role / take / two-eyes, P0002 not found,
-- 22023 invalid input, 55000 wrong state, 55P03 taken by someone else,
-- 23503 legal hold on a target that does not exist.
--
-- The console schema is created by 20261122100400_console_review_api.sql;
-- `if not exists` keeps this file applicable on its own.
-- ============================================================================

create schema if not exists console;
revoke all on schema console from public;
grant usage on schema console to authenticated;

-- --- case notes (a plain admin on a ban appeal "may add a note", lab aCaseAppeal) ---
create table moderation.case_notes (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references moderation.conduct_cases (id) on delete cascade,
  author_id uuid not null references auth.users (id),
  text text not null check (char_length(text) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index idx_case_notes_case on moderation.case_notes (case_id, created_at);
alter table moderation.case_notes enable row level security;
revoke all on moderation.case_notes from public, anon, authenticated;
grant select, insert, update, delete on moderation.case_notes to service_role;

-- --- private helpers (no client role may execute them) ------------------------

-- Severity order of the ladder penalties; content_removed is not on it (null).
create function moderation.penalty_rank(p text)
  returns integer language sql immutable set search_path = '' as $$
  select array_position(array['warning', 'suspension_24h', 'suspension_7d', 'permanent_ban'], p);
$$;

create function moderation.active_strikes(u uuid)
  returns integer language sql stable set search_path = '' as $$
  select count(*)::int from public.moderation_actions a
   where a.target_user_id = u and a.strike_expires_at > now() and a.appeal_status <> 'overturned';
$$;

-- Mirror of ladderProposal: the top step repeats.
create function moderation.ladder_proposal(u uuid)
  returns text language sql stable set search_path = '' as $$
  select c.ladder[least(moderation.active_strikes(u), cardinality(c.ladder) - 1) + 1]
    from moderation.moderation_config c;
$$;

create function moderation.refresh_account_penalty(u uuid)
  returns void language sql set search_path = '' as $$
  update public.profiles p
     set account_status = case
           when exists (select 1 from public.moderation_actions a
                         where a.target_user_id = u and a.penalty_type = 'permanent_ban'
                           and a.appeal_status <> 'overturned')
             then case when p.account_status = 'active' then 'banned' else p.account_status end
           when p.account_status = 'banned' then 'active'
           else p.account_status
         end,
         suspended_until = (select max(a.ends_at) from public.moderation_actions a
                             where a.target_user_id = u and a.ends_at > now()
                               and a.penalty_type in ('suspension_24h', 'suspension_7d')
                               and a.appeal_status <> 'overturned')
   where p.id = u;
$$;

-- One penalty record. The decider is the caller (a staff account).
create function moderation.record_action(
  p_user uuid, p_case uuid, p_rule text, p_penalty public.moderation_penalty_type,
  p_strike_expires_at timestamptz, p_content_ref jsonb, p_reason text,
  p_starts timestamptz, p_appeal_status public.appeal_status
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_dur interval := case p_penalty when 'suspension_24h' then interval '24 hours'
                                   when 'suspension_7d' then interval '7 days' end;
  v_id uuid;
begin
  insert into public.moderation_actions (
    target_user_id, decided_by_moderator_id, reason, rule_violated, penalty_type, penalty_duration,
    appealable, appeal_status, appeal_decided_by_moderator_id, appeal_decided_at,
    case_id, rule_key, strike_expires_at, ends_at, content_ref
  ) values (
    p_user, auth.uid(), p_reason, p_rule, p_penalty, v_dur,
    p_appeal_status = 'none', p_appeal_status,
    case when p_appeal_status <> 'none' then auth.uid() end,
    case when p_appeal_status <> 'none' then now() end,
    p_case, p_rule, p_strike_expires_at, p_starts + v_dur, p_content_ref
  ) returning id into v_id;
  perform moderation.refresh_account_penalty(p_user);
  return v_id;
end;
$$;

-- Overturn: the strike is void, removed text is restored (unless the caller
-- keeps it, as reduce does), and the account state is recomputed.
create function moderation.void_action(p_action_id uuid, p_actor uuid, p_restore boolean)
  returns void language plpgsql set search_path = '' as $$
declare
  a public.moderation_actions;
begin
  update public.moderation_actions x
     set appeal_status = 'overturned', appeal_decided_by_moderator_id = p_actor, appeal_decided_at = now()
   where x.id = p_action_id
  returning * into a;
  -- Text another standing action removed stays removed.
  if p_restore and (a.content_ref ->> 'removed')::boolean
     and not exists (select 1 from public.moderation_actions o
                      where o.id <> a.id and o.appeal_status <> 'overturned'
                        and o.content_ref ->> 'id' = a.content_ref ->> 'id'
                        and (o.content_ref ->> 'removed')::boolean) then
    case a.content_ref ->> 'kind'
      when 'post' then update public.posts set removed_at = null where id = (a.content_ref ->> 'id')::uuid;
      when 'comment' then update public.comments set removed_at = null where id = (a.content_ref ->> 'id')::uuid;
      when 'message' then update public.messages set removed_at = null where id = (a.content_ref ->> 'id')::uuid;
      else null;
    end case;
  end if;
  perform moderation.refresh_account_penalty(a.target_user_id);
end;
$$;

-- The content a case is about: live, else the snapshot taken at creation.
create function moderation.case_content(c moderation.conduct_cases)
  returns jsonb language sql stable set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('kind', 'post', 'id', p.id, 'text', p.text, 'created_at', p.created_at,
                               'removed', p.removed_at is not null, 'deleted', false,
                               'deleted_by_owner', p.deleted_by_owner_at is not null)
       from public.posts p where p.id = c.post_id),
    (select jsonb_build_object('kind', 'comment', 'id', x.id, 'text', x.text, 'created_at', x.created_at,
                               'removed', x.removed_at is not null, 'deleted', false,
                               'deleted_by_owner', x.deleted_by_owner_at is not null)
       from public.comments x where x.id = c.comment_id),
    (select jsonb_build_object('kind', 'message', 'id', m.id, 'text', m.text, 'created_at', m.created_at,
                               'removed', m.removed_at is not null, 'deleted', false,
                               'deleted_by_owner', m.deleted_by_owner_at is not null)
       from public.messages m where m.id = c.message_id),
    (c.content_snapshot - 'author_id')
      || jsonb_build_object('id', null, 'removed', false, 'deleted', true, 'deleted_by_owner', false)
  );
$$;

-- A staff member's display name (holder, decider, reviewer, actor). Staff
-- names are shown to admins; app users' names come from profiles.
create function moderation.staff_name(u uuid)
  returns text language sql stable set search_path = '' as $$
  select m.display_name from staff.members m where m.user_id = u;
$$;

-- Where the case's post or comment lives, as the lab's header shows it:
-- the post's first audience (pick order), the group's name, and for a comment
-- the post author's name. A family space is never named (only its audience
-- kind). Null for messages, users and snapshots.
create function moderation.case_context(c moderation.conduct_cases)
  returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
           'audience', au.kind,
           'group_name', g.name,
           'post_author_name', case when c.comment_id is not null then a.display_name end)
    from public.posts p
    left join lateral (select x.kind, x.group_id from public.post_audiences x
                        where x.post_id = p.id order by x.position, x.created_at limit 1) au on true
    left join public.groups g on au.kind = 'group' and g.id = au.group_id
    left join public.profiles a on a.id = p.author_id
   where p.id = coalesce(c.post_id, (select x.post_id from public.comments x where x.id = c.comment_id));
$$;

-- What a report is about, for grouping sibling reports: the content, or the
-- user for a report on a user. Null (never equal) when the content is gone.
create function moderation.case_target(c moderation.conduct_cases)
  returns text language sql immutable set search_path = '' as $$
  select case
    when c.post_id is not null then 'post:' || c.post_id
    when c.comment_id is not null then 'comment:' || c.comment_id
    when c.message_id is not null then 'message:' || c.message_id
    when c.kind = 'report' and c.content_snapshot is null and c.pattern is null
         and c.subject_user_id is not null then 'user:' || c.subject_user_id
  end;
$$;

create function moderation.case_target_kind(c moderation.conduct_cases)
  returns text language sql stable set search_path = '' as $$
  select coalesce(
    split_part(moderation.case_target(c), ':', 1),
    c.content_snapshot ->> 'kind',
    case c.kind when 'prohibited_media' then 'profile_photo' when 'report' then 'user' end
  );
$$;

-- The case's media: of its content, its prohibited decision, or the avatar of
-- a reported user.
create function moderation.case_media(c moderation.conduct_cases)
  returns setof public.media_items language sql stable set search_path = '' as $$
  select m.* from public.media_items m
   where m.post_id = c.post_id or m.comment_id = c.comment_id or m.message_id = c.message_id
      or m.id = (select d.media_item_id from moderation.media_decisions d where d.id = c.media_decision_id)
      or (moderation.case_target(c) = 'user:' || c.subject_user_id and m.profile_id = c.subject_user_id)
   order by m.created_at, m.id;
$$;

-- A chip (mirror of adminCaseView media): levels only once resolved; no path.
create function moderation.media_chip(m public.media_items)
  returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id,
    'levels', case when m.classification in ('general', 'contains_women') then jsonb_build_object(
      'sex', m.sex_level, 'violence', m.violence_level, 'religion', m.religion_level, 'addictions', m.addictions_level) end,
    'removed', m.classification = 'removed');
$$;

-- The reporter as reliability numbers (adminCaseView.reporter).
create function moderation.reporter_numbers(r uuid)
  returns jsonb language sql stable set search_path = '' as $$
  select case when r is not null then jsonb_build_object(
    'hidden', true,
    'reports_last_30d', (select count(*)::int from public.reports x
                          where x.reporter_id = r and x.created_at > now() - interval '30 days'),
    'dismissed_ratio', (select coalesce(round(count(*) filter (where c.resolution in ('dismissed', 'false_report'))::numeric
                                              / nullif(count(*), 0), 2), 0)
                          from moderation.conduct_cases c
                         where c.reporter_id = r and c.kind = 'report' and c.status = 'resolved'))
  end;
$$;

-- What the user-facing detail says triggered the action (my_account_restriction).
create function moderation.action_content_ref(c moderation.conduct_cases, p_removed boolean)
  returns jsonb language sql stable set search_path = '' as $$
  select case
    when x.content is not null then jsonb_build_object(
      'kind', x.content ->> 'kind', 'id', x.content -> 'id', 'created_at', x.content -> 'created_at',
      'excerpt', left(nullif(x.content ->> 'text', ''), 200), 'media', c.kind = 'prohibited_media',
      'removed', p_removed)
    when x.avatar is not null then jsonb_build_object(
      'kind', 'profile_photo', 'id', (x.avatar).id, 'created_at', (x.avatar).created_at,
      'excerpt', null, 'media', true, 'removed', false)
  end
  from (select moderation.case_content(c) as content,
               (select m from public.media_items m
                  join moderation.media_decisions d on d.media_item_id = m.id
                 where d.id = c.media_decision_id and m.profile_id is not null) as avatar) x;
$$;

-- The caller's live take on an open case, row-locked.
create function moderation.case_taken(p_case_id uuid)
  returns moderation.conduct_cases language plpgsql set search_path = '' as $$
declare
  c moderation.conduct_cases;
begin
  select * into c from moderation.conduct_cases x where x.id = p_case_id for update;
  if c.id is null then
    raise exception 'case not found' using errcode = 'P0002';
  elsif c.status = 'resolved' then
    raise exception 'case already resolved' using errcode = '55000';
  elsif c.taken_by is distinct from auth.uid() or c.taken_until <= now() then
    raise exception 'take the case first' using errcode = '42501';
  end if;
  return c;
end;
$$;

create function moderation.set_legal_hold(p_kind text, p_id uuid, p_reason text)
  returns uuid language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_kind not in ('media', 'post', 'comment', 'message', 'user') or p_id is null then
    raise exception 'target must be media, post, comment, message or user' using errcode = '22023';
  end if;
  if nullif(btrim(p_reason), '') is null then
    raise exception 'a legal hold needs a reason' using errcode = '22023';
  end if;
  select h.id into v_id from moderation.legal_holds h
   where h.released_at is null
     and p_id = case p_kind when 'media' then h.media_item_id when 'post' then h.post_id
                            when 'comment' then h.comment_id when 'message' then h.message_id else h.user_id end;
  if v_id is null then
    insert into moderation.legal_holds (media_item_id, post_id, comment_id, message_id, user_id, reason, set_by)
    values (case when p_kind = 'media' then p_id end, case when p_kind = 'post' then p_id end,
            case when p_kind = 'comment' then p_id end, case when p_kind = 'message' then p_id end,
            case when p_kind = 'user' then p_id end, btrim(p_reason), auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

create function moderation.record_authority_report(
  p_case_id uuid, p_agency text, p_reported_on date, p_reference text, p_note text
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  if nullif(btrim(p_agency), '') is null or nullif(btrim(p_reference), '') is null
     or p_reported_on is null or p_reported_on > current_date then
    raise exception 'an authorities record needs agency, a reference and a date not in the future' using errcode = '22023';
  end if;
  insert into moderation.authority_reports (case_id, agency, reported_on, reference, note, recorded_by)
  values (p_case_id, btrim(p_agency), p_reported_on, btrim(p_reference), nullif(btrim(p_note), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function
  moderation.penalty_rank(text),
  moderation.active_strikes(uuid),
  moderation.ladder_proposal(uuid),
  moderation.refresh_account_penalty(uuid),
  moderation.record_action(uuid, uuid, text, public.moderation_penalty_type, timestamptz, jsonb, text, timestamptz, public.appeal_status),
  moderation.void_action(uuid, uuid, boolean),
  moderation.case_content(moderation.conduct_cases),
  moderation.staff_name(uuid),
  moderation.case_context(moderation.conduct_cases),
  moderation.case_target(moderation.conduct_cases),
  moderation.case_target_kind(moderation.conduct_cases),
  moderation.case_media(moderation.conduct_cases),
  moderation.media_chip(public.media_items),
  moderation.reporter_numbers(uuid),
  moderation.action_content_ref(moderation.conduct_cases, boolean),
  moderation.case_taken(uuid),
  moderation.set_legal_hold(text, uuid, text),
  moderation.record_authority_report(uuid, text, date, text, text)
  from public, anon, authenticated;

-- --- cases: list, take, release --------------------------------------------------
-- Open cases urgent first, then by deadline (§10 q7); resolved ones newest
-- first. No media in the list; text only as an 80-character excerpt.
create function console.cases_list(
  p_kind moderation.case_kind default null,
  p_lane moderation.lane default null,
  p_status text default 'open',
  p_subject_user_id uuid default null,
  p_limit integer default 100
) returns table (
  id uuid, kind moderation.case_kind, lane moderation.lane, status moderation.review_status,
  created_at timestamptz, sla_due_at timestamptz, resolved_at timestamptz, resolution text,
  subject_user_id uuid, subject_name text, target_kind text, report_category text, rule_key text,
  appeal_penalty public.moderation_penalty_type, media_count integer,
  taken boolean, taken_by_me boolean, taken_until timestamptz,
  excerpt text, audience text, sibling_count integer, taken_by_name text, prohibited_group text
) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform staff.require('admin');
  if p_status is null or p_status not in ('open', 'resolved', 'all') then
    raise exception 'status must be open, resolved or all' using errcode = '22023';
  end if;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'cases.list', null, null,
                           jsonb_build_object('kind', p_kind, 'lane', p_lane, 'status', p_status,
                                              'subject_user_id', p_subject_user_id), null);
  return query
  select c.id, c.kind, c.lane, c.status, c.created_at, c.sla_due_at, c.resolved_at, c.resolution,
         c.subject_user_id, p.display_name, moderation.case_target_kind(c), c.report_category,
         case c.kind when 'prohibited_media' then 'prohibited_media' when 'penalty_appeal' then a.rule_key end,
         a.penalty_type,
         (select count(*)::int from moderation.case_media(c)),
         coalesce(c.taken_until > now(), false), coalesce(c.taken_by = auth.uid() and c.taken_until > now(), false),
         case when c.taken_until > now() then c.taken_until end,
         left(nullif(moderation.case_content(c) ->> 'text', ''), 80),
         moderation.case_context(c) ->> 'audience',
         (select count(*)::int from moderation.conduct_cases o
           where o.id <> c.id and o.kind = 'report' and o.status <> 'resolved'
             and moderation.case_target(o) = moderation.case_target(c)),
         case when c.taken_until > now() then moderation.staff_name(c.taken_by) end,
         (select d.prohibited_group from moderation.media_decisions d where d.id = c.media_decision_id)
    from moderation.conduct_cases c
    left join public.profiles p on p.id = c.subject_user_id
    left join public.moderation_actions a on a.id = c.appeal_action_id
   where (p_kind is null or c.kind = p_kind)
     and (p_lane is null or c.lane = p_lane)
     and (p_subject_user_id is null or c.subject_user_id = p_subject_user_id)
     and case p_status when 'open' then c.status <> 'resolved'
                       when 'resolved' then c.status = 'resolved' else true end
   order by case when c.status <> 'resolved' then c.lane = 'urgent' end desc nulls last,
            case when c.status <> 'resolved' then c.sla_due_at end,
            c.resolved_at desc nulls last
   limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;

create function console.case_take(p_case_id uuid)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c moderation.conduct_cases;
begin
  perform staff.require('admin');
  select * into c from moderation.conduct_cases x where x.id = p_case_id for update;
  if c.id is null then
    raise exception 'case not found' using errcode = 'P0002';
  elsif c.status = 'resolved' then
    raise exception 'case already resolved' using errcode = '55000';
  elsif c.taken_by is distinct from auth.uid() and c.taken_until > now() then
    raise exception 'case is taken by someone else' using errcode = '55P03';
  end if;
  update moderation.conduct_cases x
     set taken_by = auth.uid(), status = 'in_review',
         taken_until = now() + make_interval(mins => (select k.case_lock_minutes from moderation.moderation_config k))
   where x.id = c.id
  returning * into c;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.take', 'case', c.id::text, null, null);
  return jsonb_build_object('id', c.id, 'taken_until', c.taken_until);
end;
$$;

create function console.case_release(p_case_id uuid)
  returns void language plpgsql security definer set search_path = '' as $$
begin
  perform staff.require('admin');
  update moderation.conduct_cases x
     set taken_by = null, taken_until = null, status = 'pending'
   where x.id = p_case_id and x.taken_by = auth.uid() and x.status <> 'resolved';
  if not found then
    raise exception 'no take on this case' using errcode = '42501';
  end if;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.release', 'case', p_case_id::text, null, null);
end;
$$;

-- --- case view ----------------------------------------------------------------------
-- adminCaseView plus what the screens need: report data, the prohibited
-- verdict, the appealed action, sibling open reports on the same target (§10
-- q1), the subject's history summary (numbers and the last 3 decisions,
-- never lists of people), the configured ladder and the case notes.
create function console.case_get(p_case_id uuid)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c moderation.conduct_cases;
  v_content jsonb;
  v_out jsonb;
begin
  perform staff.require('admin');
  select * into c from moderation.conduct_cases x where x.id = p_case_id;
  if c.id is null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  v_content := moderation.case_content(c);

  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'lane', c.lane, 'status', c.status,
    'created_at', c.created_at, 'sla_due_at', c.sla_due_at,
    'resolved_at', c.resolved_at, 'resolution', c.resolution,
    'taken', coalesce(c.taken_until > now(), false),
    'taken_by_me', coalesce(c.taken_by = auth.uid() and c.taken_until > now(), false),
    'taken_until', case when c.taken_until > now() then c.taken_until end,
    'subject_user_id', c.subject_user_id,
    'subject', (select jsonb_build_object(
                  'display_name', p.display_name, 'account_status', p.account_status,
                  'suspended_until', case when p.suspended_until > now() then p.suspended_until end,
                  'active_strikes', moderation.active_strikes(p.id),
                  'ladder_proposal', moderation.ladder_proposal(p.id),
                  'actions_total', (select count(*)::int from public.moderation_actions a where a.target_user_id = p.id),
                  'open_cases', (select count(*)::int from moderation.conduct_cases o
                                  where o.subject_user_id = p.id and o.status <> 'resolved'),
                  'created_at', p.created_at,
                  'next_strike_expiry', (select min(a.strike_expires_at) from public.moderation_actions a
                                          where a.target_user_id = p.id and a.strike_expires_at > now()
                                            and a.appeal_status <> 'overturned'),
                  -- Earlier decisions: not this case's, not the appealed one.
                  'last_decisions', coalesce((
                    select jsonb_agg(jsonb_build_object('rule_key', x.rule_key, 'penalty_type', x.penalty_type,
                                                        'created_at', x.created_at) order by x.created_at desc)
                      from (select a.* from public.moderation_actions a
                             where a.target_user_id = p.id and a.case_id is distinct from c.id
                               and a.id is distinct from c.appeal_action_id
                             order by a.created_at desc limit 3) x), '[]'::jsonb),
                  'reports_90d', jsonb_build_object(
                    'filed', (select count(*)::int from public.reports r
                               where r.reporter_id = p.id and r.created_at > now() - interval '90 days'),
                    'filed_dismissed_ratio', (
                      select coalesce(round(count(*) filter (where o.resolution in ('dismissed', 'false_report'))::numeric
                                            / nullif(count(*), 0), 2), 0)
                        from moderation.conduct_cases o
                       where o.reporter_id = p.id and o.kind = 'report' and o.status = 'resolved'
                         and o.created_at > now() - interval '90 days'),
                    'received', (select count(*)::int from moderation.conduct_cases o
                                  where o.subject_user_id = p.id and o.kind = 'report'
                                    and o.created_at > now() - interval '90 days'),
                    'received_upheld', (select count(*)::int from moderation.conduct_cases o
                                         where o.subject_user_id = p.id and o.kind = 'report'
                                           and o.created_at > now() - interval '90 days'
                                           and o.resolution in ('penalized', 'content_removed'))))
                  from public.profiles p where p.id = c.subject_user_id),
    'target_kind', moderation.case_target_kind(c),
    'content', (v_content - 'text') || jsonb_build_object('context', moderation.case_context(c)),
    'text', v_content ->> 'text',
    'media', coalesce((select jsonb_agg(moderation.media_chip(m)) from moderation.case_media(c) m), '[]'::jsonb),
    'media_waiting', (select count(*)::int from moderation.case_media(c) m
                       where exists (select 1 from moderation.review_queue t
                                      where t.media_item_id = m.id and t.status <> 'resolved')),
    'report', case when c.report_category is not null
                   then jsonb_build_object('category', c.report_category, 'note', c.reporter_note) end,
    'reporter', moderation.reporter_numbers(c.reporter_id),
    'prohibited', (select jsonb_build_object(
                     'group', d.prohibited_group, 'decided_at', d.created_at,
                     'reviewer_name', moderation.staff_name(d.reviewer_id),
                     'source', (select t.reason from moderation.review_queue t where t.id = d.task_id),
                     'copies', (select count(*)::int from moderation.media_decisions x where x.propagated_from = d.id))
                     from moderation.media_decisions d where d.id = c.media_decision_id),
    'appeal', (select jsonb_build_object(
                 'action_id', a.id, 'penalty_type', a.penalty_type, 'rule_key', a.rule_key,
                 'decided_at', a.created_at, 'ends_at', a.ends_at, 'strike_expires_at', a.strike_expires_at,
                 'appeal_status', a.appeal_status, 'note', c.appeal_note, 'content_ref', a.content_ref,
                 'origin_case_id', a.case_id, 'requires_senior', a.penalty_type = 'permanent_ban',
                 'decided_by_name', moderation.staff_name(a.decided_by_moderator_id))
                 from public.moderation_actions a where a.id = c.appeal_action_id),
    'pattern', c.pattern,
    'sibling_reports', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'category', o.report_category, 'created_at', o.created_at)
                       order by o.created_at)
        from moderation.conduct_cases o
       where o.id <> c.id and o.kind = 'report' and o.status <> 'resolved'
         and moderation.case_target(o) = moderation.case_target(c)), '[]'::jsonb),
    'ladder', (select to_jsonb(k.ladder) from moderation.moderation_config k),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('by_name', moderation.staff_name(n.author_id), 'at', n.created_at, 'text', n.text)
                       order by n.created_at)
        from moderation.case_notes n where n.case_id = c.id), '[]'::jsonb)
  ) into v_out;

  perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.get', 'case', c.id::text, null, null);
  return v_out;
end;
$$;

-- Fork 25: the reported message and the `p_before_count` before it. Counts
-- are 5, 15, 25 … 105; each step past 5 needs a reason (its own audit row),
-- and a call may go at most 10 past the most this admin already opened on
-- this case. Text only, media as chips, the other party anonymized: no
-- message id (an id would identify them through user_search). A deleted
-- message falls back to the case snapshot alone.
create function console.case_message_context(p_case_id uuid, p_before_count integer default 5, p_reason text default null)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c moderation.conduct_cases;
  m public.messages;
  v_reason text := nullif(btrim(p_reason), '');
  v_msgs jsonb;
  v_earlier integer := 0;
  v_opened integer;
begin
  perform staff.require('admin');
  if p_before_count is null or p_before_count not between 5 and 105 or p_before_count % 10 <> 5 then
    raise exception 'before_count must be 5, 15, 25 … 105' using errcode = '22023';
  end if;
  if p_before_count > 5 and v_reason is null then
    raise exception 'more than 5 earlier messages needs a reason' using errcode = '22023';
  end if;
  select * into c from moderation.conduct_cases x where x.id = p_case_id;
  if c.id is null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  select coalesce(max((l.detail ->> 'before_count')::int), 5) into v_opened
    from moderation.audit_log l
   where l.actor_id = auth.uid() and l.action = 'case.message_context' and l.target_id = c.id::text;
  if p_before_count > v_opened + 10 then
    raise exception 'open earlier messages 10 at a time' using errcode = '22023';
  end if;
  select * into m from public.messages x where x.id = c.message_id;

  if m.id is not null then
    select count(*)::int into v_earlier from public.messages x
     where x.conversation_id = m.conversation_id and (x.created_at, x.id) < (m.created_at, m.id);
    select jsonb_agg(jsonb_build_object(
             'id', case when t.sender_id = m.sender_id then t.id end,
             'from', case when t.sender_id = m.sender_id then 'subject' else 'other' end,
             'created_at', t.created_at, 'text', t.text, 'reported', t.id = m.id, 'deleted', false,
             'removed', t.removed_at is not null, 'deleted_for_everyone', t.deleted_for_everyone,
             'deleted_by_owner', t.deleted_by_owner_at is not null,
             'media', coalesce((select jsonb_agg(moderation.media_chip(mi) order by mi.created_at, mi.id)
                                  from public.media_items mi where mi.message_id = t.id), '[]'::jsonb))
           order by t.created_at, t.id)
      into v_msgs
      from (select x.* from public.messages x
             where x.conversation_id = m.conversation_id and (x.created_at, x.id) <= (m.created_at, m.id)
             order by x.created_at desc, x.id desc
             limit p_before_count + 1) t;
  elsif c.content_snapshot ->> 'kind' = 'message' then
    v_msgs := jsonb_build_array(jsonb_build_object(
      'id', null, 'from', 'subject', 'created_at', c.content_snapshot -> 'created_at',
      'text', c.content_snapshot ->> 'text', 'reported', true, 'deleted', true, 'removed', false,
      'deleted_for_everyone', false, 'deleted_by_owner', false, 'media', '[]'::jsonb));
  else
    raise exception 'case has no message' using errcode = '22023';
  end if;

  perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.message_context', 'case', c.id::text,
                           jsonb_build_object('before_count', p_before_count), v_reason);
  return jsonb_build_object('messages', v_msgs, 'has_more', v_earlier > p_before_count);
end;
$$;

create function console.case_reveal_reporter(p_case_id uuid, p_reason text)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_out jsonb;
begin
  perform staff.require('admin');
  if nullif(btrim(p_reason), '') is null then
    raise exception 'revealing the reporter needs a reason' using errcode = '22023';
  end if;
  select jsonb_build_object('reporter_id', c.reporter_id, 'display_name', p.display_name) into v_out
    from moderation.conduct_cases c
    left join public.profiles p on p.id = c.reporter_id
   where c.id = p_case_id and c.reporter_id is not null;
  if v_out is null then
    raise exception 'case not found or has no reporter' using errcode = 'P0002';
  end if;
  -- The reporter's id is NOT in the detail: admins read conduct audit rows.
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.reveal_reporter', 'case', p_case_id::text,
                           null, btrim(p_reason));
  return v_out;
end;
$$;

-- A note on a case (1–1000 characters), e.g. a plain admin on a ban appeal
-- that only a senior admin may decide. The case must be held by someone: the
-- caller, or another admin (a note never needs to wrest a case away).
create function console.case_note(p_case_id uuid, p_note text)
  returns void language plpgsql security definer set search_path = '' as $$
declare
  c moderation.conduct_cases;
  v_note text := btrim(p_note);
begin
  perform staff.require('admin');
  if v_note is null or char_length(v_note) not between 1 and 1000 then
    raise exception 'a note must be 1–1000 characters' using errcode = '22023';
  end if;
  select * into c from moderation.conduct_cases x where x.id = p_case_id;
  if c.id is null then
    raise exception 'case not found' using errcode = 'P0002';
  elsif c.status = 'resolved' then
    raise exception 'case already resolved' using errcode = '55000';
  elsif c.taken_until is null or c.taken_until <= now() then
    raise exception 'take the case first' using errcode = '42501';
  end if;
  insert into moderation.case_notes (case_id, author_id, text) values (c.id, auth.uid(), v_note);
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.note', 'case', c.id::text, null, v_note);
end;
$$;

-- --- decide -------------------------------------------------------------------------
-- p_decision: {type, rule_key?, penalty?, reason?, confirm_name?, remove_content?,
-- counts_as_strike?, authority?: {agency, reported_on, reference, note?},
-- also_resolve?: uuid[], media_ids?: uuid[], urgent?: bool}. See §3.4 and the
-- signature list in the Task 8 report.
create function console.case_decide(p_case_id uuid, p_decision jsonb)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c moderation.conduct_cases;
  cfg moderation.moderation_config := moderation.get_moderation_config();
  v_type text := p_decision ->> 'type';
  v_rule moderation.rules;
  v_subject public.profiles;
  v_penalty text := p_decision ->> 'penalty';
  v_proposal text;
  v_allowed text[];
  v_reason text := nullif(btrim(p_decision ->> 'reason'), '');
  v_remove boolean := coalesce((p_decision ->> 'remove_content')::boolean, false);
  v_strike timestamptz;
  v_siblings uuid[];
  v_resolution text;
  v_action uuid;
  v_new_case uuid;
  v_holds uuid[] := '{}';
  v_authority uuid;
  v_tasks integer := 0;
  v_content jsonb;
  m public.media_items;
begin
  perform staff.require('admin');
  c := moderation.case_taken(p_case_id);
  -- Serialise decisions on one person; later statements see the committed state.
  perform 1 from public.profiles p where p.id = c.subject_user_id for update;
  if jsonb_typeof(p_decision) is distinct from 'object'
     or v_type is null or v_type not in ('dismiss', 'false_report', 'remove_content', 'ladder', 'direct', 'send_media') then
    raise exception 'decision type must be dismiss, false_report, remove_content, ladder, direct or send_media'
      using errcode = '22023';
  end if;
  if c.kind = 'penalty_appeal' then
    raise exception 'a penalty appeal is decided with appeal_decide' using errcode = '22023';
  end if;

  -- Sibling reports (§10 q1): open reports on the same target, chosen by the admin.
  v_siblings := coalesce(array(select jsonb_array_elements_text(coalesce(p_decision -> 'also_resolve', '[]')))::uuid[], '{}');
  if exists (select 1 from unnest(v_siblings) s(id)
              where not exists (select 1 from moderation.conduct_cases o
                                 where o.id = s.id and o.id <> c.id and o.kind = 'report' and o.status <> 'resolved'
                                   and moderation.case_target(o) = moderation.case_target(c))) then
    raise exception 'also_resolve holds a case that is not an open report on the same target' using errcode = '22023';
  end if;
  if exists (select 1 from moderation.conduct_cases o
              where o.id = any (v_siblings) and o.taken_by <> auth.uid() and o.taken_until > now()) then
    raise exception 'a sibling report is taken by someone else' using errcode = '55P03';
  end if;

  v_content := moderation.case_content(c);

  if v_type = 'send_media' then
    for m in
      select * from moderation.case_media(c) x
       where x.classification in ('general', 'contains_women')
         and (p_decision -> 'media_ids' is null
              or x.id::text in (select jsonb_array_elements_text(p_decision -> 'media_ids')))
         and not exists (select 1 from moderation.review_queue t where t.media_item_id = x.id and t.status <> 'resolved')
    loop
      insert into moderation.review_queue (reason, media_item_id, post_id, comment_id, message_id, subject_user_id, lane)
      values ('admin_request', m.id, m.post_id, m.comment_id, m.message_id, m.uploader_id,
              case when coalesce((p_decision ->> 'urgent')::boolean, false) then 'urgent' else 'images' end::moderation.lane);
      v_tasks := v_tasks + 1;
    end loop;
    if v_tasks = 0 then
      raise exception 'no classified media without an open task to send' using errcode = '55000';
    end if;
    -- The case stays open, "waiting for review" (media_waiting), back in the list.
    update moderation.conduct_cases x set taken_by = null, taken_until = null, status = 'pending' where x.id = c.id;
    perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.decide', 'case', c.id::text,
                             jsonb_build_object('decision', p_decision, 'tasks', v_tasks), null);
    return jsonb_build_object('case_id', c.id, 'resolution', null, 'tasks_created', v_tasks);
  end if;

  if v_type = 'false_report' and (c.kind <> 'report' or c.reporter_id is null) then
    raise exception 'false_report needs a report case with a reporter' using errcode = '22023';
  end if;

  if v_type in ('remove_content', 'ladder', 'direct') then
    select * into v_rule from moderation.rules r where r.key = p_decision ->> 'rule_key';
    if v_rule.key is null then
      raise exception 'unknown rule_key' using errcode = '22023';
    end if;
    select * into v_subject from public.profiles p where p.id = c.subject_user_id;
    if v_subject.id is null then
      raise exception 'the subject account no longer exists' using errcode = '55000';
    end if;

    if v_type = 'remove_content' then
      v_penalty := 'content_removed';
      v_remove := true;
    elsif v_type = 'ladder' then
      if v_rule.track <> 'ladder' then
        raise exception 'rule is not on the ladder track' using errcode = '22023';
      end if;
      v_proposal := moderation.ladder_proposal(v_subject.id);
      v_penalty := coalesce(v_penalty, v_proposal);
      if not v_penalty = any (cfg.ladder) then
        raise exception 'penalty is not a ladder step' using errcode = '22023';
      elsif moderation.penalty_rank(v_penalty) > moderation.penalty_rank(v_proposal) then
        raise exception 'penalty is above the ladder proposal' using errcode = '22023';
      elsif v_penalty <> v_proposal and v_reason is null then
        raise exception 'a step below the proposal needs a reason' using errcode = '22023';
      elsif v_penalty = 'permanent_ban' and (p_decision ->> 'confirm_name') is distinct from v_subject.display_name then
        raise exception 'a permanent ban needs the user''s display name typed exactly' using errcode = '22023';
      end if;
      v_strike := now() + make_interval(days => cfg.strike_days);
    else
      if v_rule.track <> 'direct' then
        raise exception 'rule is not on the direct track' using errcode = '22023';
      end if;
      v_allowed := case v_rule.key
        when 'minors_risk' then array['permanent_ban']
        when 'physical_threat' then array['permanent_ban']
        when 'severe_harassment' then array['suspension_7d', 'permanent_ban']
        when 'dangerous_misinformation' then array['warning', 'suspension_24h', 'suspension_7d']
      end;
      v_penalty := coalesce(v_penalty, case when cardinality(v_allowed) = 1 then v_allowed[1] end);
      if v_penalty is null or not v_penalty = any (v_allowed) then
        raise exception 'penalty is not allowed for this rule' using errcode = '22023';
      end if;
      v_remove := v_remove or v_rule.key = 'dangerous_misinformation';
      if coalesce((p_decision ->> 'counts_as_strike')::boolean, false) then
        v_strike := now() + make_interval(days => cfg.strike_days);
      end if;
      if v_rule.key = 'minors_risk' and jsonb_typeof(p_decision -> 'authority') is distinct from 'object' then
        raise exception 'minors_risk needs the authorities record' using errcode = '22023';
      end if;
    end if;

    if v_remove and (v_content is null or (v_content ->> 'deleted')::boolean) then
      raise exception 'no text content to remove' using errcode = '22023';
    end if;
    if v_remove then
      case v_content ->> 'kind'
        when 'post' then update public.posts set removed_at = now() where id = c.post_id;
        when 'comment' then update public.comments set removed_at = now() where id = c.comment_id;
        else update public.messages set removed_at = now() where id = c.message_id;
      end case;
    end if;

    v_action := moderation.record_action(
      v_subject.id, c.id, v_rule.key, v_penalty::public.moderation_penalty_type, v_strike,
      moderation.action_content_ref(c, v_remove), coalesce(v_reason, v_rule.key), now(), 'none');

    if v_rule.key = 'minors_risk' then
      v_authority := moderation.record_authority_report(
        c.id, p_decision -> 'authority' ->> 'agency', (p_decision -> 'authority' ->> 'reported_on')::date,
        p_decision -> 'authority' ->> 'reference', p_decision -> 'authority' ->> 'note');
      -- The hold freezes the evidence: the prohibited item, the content, else the account.
      select coalesce(array_agg(moderation.set_legal_hold(t.kind, t.id, 'minors_risk: case ' || c.id)), '{}')
        into v_holds
        from (values ('media', (select d.media_item_id from moderation.media_decisions d where d.id = c.media_decision_id)),
                     ('post', c.post_id), ('comment', c.comment_id), ('message', c.message_id)) t(kind, id)
       where t.id is not null;
      if cardinality(v_holds) = 0 then
        v_holds := array[moderation.set_legal_hold('user', v_subject.id, 'minors_risk: case ' || c.id)];
      end if;
    end if;
    v_resolution := case when v_type = 'remove_content' then 'content_removed' else 'penalized' end;
  else
    v_resolution := case v_type when 'false_report' then 'false_report' else 'dismissed' end;
  end if;

  update moderation.conduct_cases x
     set status = 'resolved', resolved_by = auth.uid(), resolved_at = now(), taken_by = null, taken_until = null,
         resolution = case when x.id = c.id or v_resolution <> 'false_report' then v_resolution else 'dismissed' end
   where x.id = c.id or x.id = any (v_siblings);
  update public.reports r set status = 'resolved'
   where r.id in (select x.report_id from moderation.conduct_cases x where x.id = c.id or x.id = any (v_siblings));

  -- §3.4: a false report opens a case against the reporter; no automatic strike.
  -- The new case names the reporter, so it is a reveal: log it as one.
  if v_type = 'false_report' then
    perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.reveal_reporter', 'case', c.id::text,
                             null, 'false_report decision');
    insert into moderation.conduct_cases (kind, subject_user_id, report_category, pattern)
    values ('report', c.reporter_id, 'false_reporting', jsonb_build_object('false_report_case', c.id))
    returning id into v_new_case;
  end if;

  perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.decide', 'case', c.id::text,
                           jsonb_build_object('decision', p_decision - 'reason', 'resolution', v_resolution,
                                              'action_id', v_action, 'siblings', to_jsonb(v_siblings),
                                              'new_case_id', v_new_case, 'legal_holds', to_jsonb(v_holds),
                                              'authority_report_id', v_authority),
                           v_reason);
  return jsonb_build_object(
    'case_id', c.id, 'resolution', v_resolution, 'action_id', v_action, 'resolved_siblings', cardinality(v_siblings),
    'new_case_id', v_new_case, 'legal_hold_ids', to_jsonb(v_holds), 'authority_report_id', v_authority);
end;
$$;

-- §3.4 penalty appeal: uphold, reduce (lower penalty replaces the action), or
-- overturn (strike void, removed text restored, suspension or ban lifted).
create function console.appeal_decide(
  p_case_id uuid, p_outcome text, p_reduced_to public.moderation_penalty_type default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c moderation.conduct_cases;
  a public.moderation_actions;
  v_new uuid;
  v_note text := nullif(btrim(p_note), '');
begin
  perform staff.require('admin');
  c := moderation.case_taken(p_case_id);
  if c.kind <> 'penalty_appeal' then
    raise exception 'not a penalty appeal' using errcode = '22023';
  end if;
  perform 1 from public.profiles p
   where p.id = (select x.target_user_id from public.moderation_actions x where x.id = c.appeal_action_id)
     for update;
  select * into a from public.moderation_actions x where x.id = c.appeal_action_id for update;
  if a.id is null then
    raise exception 'appealed action not found' using errcode = 'P0002';
  end if;
  if a.penalty_type = 'permanent_ban' and staff.current_role() <> 'senior_admin' then
    raise exception 'a permanent-ban appeal needs a senior admin' using errcode = '42501';
  end if;
  if a.appeal_status <> 'pending' then
    raise exception 'the appeal was already decided' using errcode = '55000';
  end if;

  case p_outcome
    when 'uphold' then
      update public.moderation_actions x
         set appeal_status = 'upheld', appeal_decided_by_moderator_id = auth.uid(), appeal_decided_at = now()
       where x.id = a.id;
    when 'overturn' then
      perform moderation.void_action(a.id, auth.uid(), true);
    when 'reduce' then
      if p_reduced_to is null or moderation.penalty_rank(p_reduced_to::text) is null
         or moderation.penalty_rank(a.penalty_type::text) is null
         or moderation.penalty_rank(p_reduced_to::text) >= moderation.penalty_rank(a.penalty_type::text) then
        raise exception 'reduced_to must be a lower penalty than the appealed one' using errcode = '22023';
      end if;
      v_new := moderation.record_action(
        a.target_user_id, a.case_id, a.rule_key, p_reduced_to, a.strike_expires_at, a.content_ref,
        coalesce(v_note, 'reduced on appeal'), a.created_at, 'upheld');
      update public.moderation_actions x set reduced_to_action_id = v_new where x.id = a.id;
      perform moderation.void_action(a.id, auth.uid(), false);
    else
      raise exception 'outcome must be uphold, reduce or overturn' using errcode = '22023';
  end case;

  update moderation.conduct_cases x
     set status = 'resolved', resolved_by = auth.uid(), resolved_at = now(), taken_by = null, taken_until = null,
         resolution = case p_outcome when 'uphold' then 'upheld' when 'reduce' then 'reduced' else 'overturned' end
   where x.id = c.id;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'appeal.decide', 'case', c.id::text,
                           jsonb_build_object('outcome', p_outcome, 'action_id', a.id, 'reduced_to', p_reduced_to,
                                              'new_action_id', v_new), v_note);
  return jsonb_build_object('case_id', c.id, 'outcome', p_outcome, 'action_id', a.id, 'new_action_id', v_new);
end;
$$;

-- --- legal holds and authorities (ADR 0024) ---------------------------------------------
create function console.legal_hold_set(p_target_kind text, p_target_id uuid, p_reason text)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform staff.require('admin');
  v_id := moderation.set_legal_hold(p_target_kind, p_target_id, p_reason);
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'legal_hold.set', p_target_kind, p_target_id::text,
                           jsonb_build_object('hold_id', v_id), btrim(p_reason));
  return v_id;
end;
$$;

create function console.legal_hold_release(p_hold_id uuid, p_reason text)
  returns void language plpgsql security definer set search_path = '' as $$
begin
  perform staff.require('senior_admin');
  if nullif(btrim(p_reason), '') is null then
    raise exception 'releasing a legal hold needs a reason' using errcode = '22023';
  end if;
  update moderation.legal_holds h set released_by = auth.uid(), released_at = now()
   where h.id = p_hold_id and h.released_at is null;
  if not found then
    raise exception 'no active hold with this id' using errcode = 'P0002';
  end if;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'legal_hold.release', 'legal_hold', p_hold_id::text,
                           null, btrim(p_reason));
end;
$$;

create function console.authority_report_record(
  p_case_id uuid, p_agency text, p_reported_on date, p_reference text, p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform staff.require('admin');
  if not exists (select 1 from moderation.conduct_cases c where c.id = p_case_id) then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  v_id := moderation.record_authority_report(p_case_id, p_agency, p_reported_on, p_reference, p_note);
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'authority_report.record', 'case', p_case_id::text,
                           jsonb_build_object('authority_report_id', v_id, 'agency', btrim(p_agency)), null);
  return v_id;
end;
$$;

-- --- users ------------------------------------------------------------------------------------
-- Numbers, never lists of people or content (invariant #5).
create function console.user_get(p_user_id uuid)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  v_out jsonb;
begin
  perform staff.require('admin');
  select * into p from public.profiles x where x.id = p_user_id;
  if p.id is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'id', p.id, 'display_name', p.display_name, 'account_status', p.account_status, 'created_at', p.created_at,
    'state', case when p.account_status = 'banned' then 'banned'
                  when p.suspended_until > now() then 'suspended' else 'none' end,
    'suspended_until', case when p.suspended_until > now() then p.suspended_until end,
    'active_strikes', coalesce((
      select jsonb_agg(jsonb_build_object('action_id', a.id, 'rule_key', a.rule_key, 'expires_at', a.strike_expires_at)
                       order by a.strike_expires_at)
        from public.moderation_actions a
       where a.target_user_id = p.id and a.strike_expires_at > now() and a.appeal_status <> 'overturned'), '[]'::jsonb),
    'ladder_proposal', moderation.ladder_proposal(p.id),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'created_at', a.created_at, 'rule_key', a.rule_key, 'penalty_type', a.penalty_type,
               'ends_at', a.ends_at, 'strike_expires_at', a.strike_expires_at, 'appeal_status', a.appeal_status,
               'appeal_decided_at', a.appeal_decided_at, 'reduced_to_action_id', a.reduced_to_action_id,
               'case_id', a.case_id, 'content_removed', coalesce((a.content_ref ->> 'removed')::boolean, false),
               'content_kind', a.content_ref ->> 'kind',
               'decided_by_name', moderation.staff_name(a.decided_by_moderator_id)) order by a.created_at desc)
        from public.moderation_actions a where a.target_user_id = p.id), '[]'::jsonb),
    'counts', jsonb_build_object(
      'reports_filed', (select count(*)::int from public.reports r where r.reporter_id = p.id),
      'reports_filed_90d', (select count(*)::int from public.reports r
                             where r.reporter_id = p.id and r.created_at > now() - interval '90 days'),
      'reports_dismissed_ratio', moderation.reporter_numbers(p.id) -> 'dismissed_ratio',
      'reports_received', (select count(*)::int from moderation.conduct_cases c
                            where c.subject_user_id = p.id and c.kind = 'report')),
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'lane', c.lane, 'status', c.status,
                                          'created_at', c.created_at, 'resolution', c.resolution)
                       order by c.created_at desc)
        from moderation.conduct_cases c where c.subject_user_id = p.id), '[]'::jsonb),
    'legal_holds', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'reason', h.reason, 'set_at', h.set_at) order by h.set_at)
        from moderation.legal_holds h where h.user_id = p.id and h.released_at is null), '[]'::jsonb)
  ) into v_out;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'user.get', 'user', p.id::text, null, null);
  return v_out;
end;
$$;

-- Exact match on display name (case-insensitive), a user id, or the id of a
-- post, comment or message that a conduct case is about (its author). Any
-- other content id finds nothing: it could unmask a transcript's other party.
create function console.user_search(p_q text)
  returns table (user_id uuid, display_name text, account_status public.account_status,
                 suspended_until timestamptz, matched text)
  language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_q text := btrim(p_q);
  v_id uuid;
begin
  perform staff.require('admin');
  if nullif(v_q, '') is null then
    raise exception 'search needs a query' using errcode = '22023';
  end if;
  if v_q ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_id := v_q::uuid;
  end if;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'user.search', null, null,
                           jsonb_build_object('q', v_q), null);
  return query
  select p.id, p.display_name, p.account_status,
         case when p.suspended_until > now() then p.suspended_until end, h.matched
    from (select x.id as uid, 'name'::text as matched from public.profiles x where lower(x.display_name) = lower(v_q)
          union all select v_id, 'user_id' where v_id is not null
          union all select x.author_id, 'post' from public.posts x
                     where x.id = v_id and exists (select 1 from moderation.conduct_cases c where c.post_id = x.id)
          union all select x.author_id, 'comment' from public.comments x
                     where x.id = v_id and exists (select 1 from moderation.conduct_cases c where c.comment_id = x.id)
          union all select x.sender_id, 'message' from public.messages x
                     where x.id = v_id and exists (select 1 from moderation.conduct_cases c where c.message_id = x.id)) h
    join public.profiles p on p.id = h.uid
   order by p.display_name, p.id
   limit 50;
end;
$$;

-- --- audit log (fork 23) -------------------------------------------------------------------------
-- Senior admins read everything; admins read conduct entries plus their own;
-- reviewers read only their own. Newest first, keyset by id; [p_from, p_to).
create function console.audit_list(
  p_actor_id uuid default null, p_action_prefix text default null, p_target_kind text default null,
  p_target_id text default null, p_before_id bigint default null, p_limit integer default 50,
  p_from timestamptz default null, p_to timestamptz default null
) returns table (id bigint, at timestamptz, actor_id uuid, actor_role text, action text,
                 target_kind text, target_id text, detail jsonb, reason text, actor_name text)
  language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_role staff.staff_role;
begin
  perform staff.require('reviewer');
  v_role := staff.current_role();
  perform moderation.audit(auth.uid(), v_role::text, 'audit.list', null, null,
                           jsonb_build_object('actor_id', p_actor_id, 'action_prefix', p_action_prefix,
                                              'target_kind', p_target_kind, 'target_id', p_target_id,
                                              'from', p_from, 'to', p_to), null);
  return query
  select l.id, l.at, l.actor_id, l.actor_role, l.action, l.target_kind, l.target_id, l.detail, l.reason,
         moderation.staff_name(l.actor_id)
    from moderation.audit_log l
   where case v_role
           when 'senior_admin' then true
           when 'admin' then l.actor_id = auth.uid()
             or split_part(l.action, '.', 1) in ('case', 'cases', 'appeal', 'legal_hold', 'authority_report', 'user', 'penalty')
           else l.actor_id = auth.uid()
         end
     and (p_actor_id is null or l.actor_id = p_actor_id)
     and (p_action_prefix is null or starts_with(l.action, p_action_prefix))
     and (p_target_kind is null or l.target_kind = p_target_kind)
     and (p_target_id is null or l.target_id = p_target_id)
     and (p_before_id is null or l.id < p_before_id)
     and (p_from is null or l.at >= p_from)
     and (p_to is null or l.at < p_to)
   order by l.id desc
   limit greatest(1, least(coalesce(p_limit, 50), 500));
end;
$$;

-- --- app-facing (§4.2): the phone reads nothing else about a penalty ---------------------------
-- One jsonb (api-client account.ts AccountRestrictionRow). The current action
-- is the standing ban, or the standing suspension ending last. A staff caller
-- or anyone without a profile gets state 'none'. SECURITY DEFINER: a banned
-- caller cannot read their own profile row through RLS.
create function public.my_account_restriction()
  returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (
    select p.id, p.suspended_until,
           case when p.account_status = 'banned' then 'banned'
                when p.suspended_until > now() then 'suspended' else 'none' end as state
      from public.profiles p
     where p.id = auth.uid() and not visibility.is_staff()
  ), act as (
    select a.* from public.moderation_actions a join me on a.target_user_id = me.id
     where a.appeal_status <> 'overturned'
       and case me.state
             when 'banned' then a.penalty_type = 'permanent_ban'
             when 'suspended' then a.penalty_type in ('suspension_24h', 'suspension_7d') and a.ends_at > now()
             else false
           end
     order by a.ends_at desc nulls last, a.created_at desc
     limit 1
  )
  select jsonb_build_object(
    'state', coalesce(me.state, 'none'),
    'until', case when me.state = 'suspended' then me.suspended_until end,
    'decided_at', act.created_at,
    'rule_key', act.rule_key,
    'action_id', act.id,
    'content_ref', case when act.content_ref is not null then jsonb_build_object(
      'kind', act.content_ref -> 'kind', 'created_at', act.content_ref -> 'created_at',
      'excerpt', act.content_ref -> 'excerpt', 'media', coalesce(act.content_ref -> 'media', 'false'::jsonb)) end,
    'appeal_state', coalesce(act.appeal_status::text, 'none'))
  from (select 1) one
  left join me on true
  left join act on true;
$$;

-- §10 q2: text only, 1–1000 characters, one appeal per action, allowed while
-- suspended or banned (account_write_allowed('appeal')). Opens a
-- penalty_appeal case (lane appeals via the lane trigger). Returns its id.
create function public.appeal_penalty(p_action_id uuid, p_note text)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_note text := btrim(p_note);
  a public.moderation_actions;
  v_case uuid;
begin
  if not visibility.account_write_allowed('appeal') then
    raise exception 'account restricted: appeal' using errcode = '42501';
  end if;
  if v_note is null or char_length(v_note) not between 1 and 1000 then
    raise exception 'appeal note must be 1–1000 characters' using errcode = '22023';
  end if;
  select * into a from public.moderation_actions x
   where x.id = p_action_id and x.target_user_id = auth.uid() for update;
  if a.id is null then
    raise exception 'action not found or not yours' using errcode = 'P0002';
  end if;
  if not a.appealable or a.appeal_status <> 'none' then
    raise exception 'this action was already appealed' using errcode = '55000';
  end if;
  update public.moderation_actions x set appeal_status = 'pending', appeal_note = v_note where x.id = a.id;
  insert into moderation.conduct_cases (kind, subject_user_id, appeal_action_id, appeal_note)
  values ('penalty_appeal', auth.uid(), a.id, v_note)
  returning id into v_case;
  perform moderation.audit(auth.uid(), 'user', 'penalty.appeal', 'moderation_action', a.id::text,
                           jsonb_build_object('case_id', v_case), null);
  return v_case;
end;
$$;

-- --- restored media goes back to an admin -------------------------------------------------------
-- Never voids, overturns or closes anything (see header). Each standing action
-- of the item's prohibited_media case(s) without a pending appeal gets a
-- system-initiated penalty_appeal case (lane appeals); a pending appeal's case
-- is flagged instead, as is a prohibited case still undecided.
create function moderation.review_on_media_restore()
  returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_cases uuid[];
  v_flag jsonb := jsonb_build_object('media_restored', true, 'media_item_id', new.id, 'restored_at', now());
  v_opened uuid[] := '{}';
  v_flagged uuid[];
  a public.moderation_actions;
  v_case uuid;
begin
  select coalesce(array_agg(c.id), '{}') into v_cases
    from moderation.conduct_cases c
    join moderation.media_decisions d on d.id = c.media_decision_id
   where c.kind = 'prohibited_media' and d.media_item_id = new.id;
  if cardinality(v_cases) = 0 then
    return null;
  end if;

  for a in
    select * from public.moderation_actions x
     where x.case_id = any (v_cases) and x.appeal_status not in ('overturned', 'pending')
     order by x.id for update
  loop
    update public.moderation_actions x set appeal_status = 'pending' where x.id = a.id;
    insert into moderation.conduct_cases (kind, subject_user_id, appeal_action_id, appeal_note, pattern)
    values ('penalty_appeal', a.target_user_id, a.id, 'media restored on classification appeal',
            v_flag || jsonb_build_object('system', true))
    returning id into v_case;
    v_opened := v_opened || v_case;
  end loop;

  with f as (
    update moderation.conduct_cases c set pattern = coalesce(c.pattern, '{}'::jsonb) || v_flag
     where c.status <> 'resolved' and not c.id = any (v_opened)
       and (c.id = any (v_cases)
            or c.appeal_action_id in (select x.id from public.moderation_actions x
                                       where x.case_id = any (v_cases) and x.appeal_status = 'pending'))
    returning c.id
  ) select coalesce(array_agg(f.id), '{}') into v_flagged from f;

  perform moderation.audit(auth.uid(), coalesce(staff.current_role()::text, 'system'), 'penalty.media_restored_review',
                           'media_item', new.id::text,
                           jsonb_build_object('cases', to_jsonb(v_cases), 'opened', to_jsonb(v_opened),
                                              'flagged', to_jsonb(v_flagged), 'classification', new.classification),
                           null);
  return null;
end;
$$;

create trigger media_items_review_on_restore
  after update of classification on public.media_items
  for each row when (old.classification = 'removed' and new.classification <> 'removed')
  execute function moderation.review_on_media_restore();

-- --- penalized users read their action without the admin's free text (P7) ---------------------
revoke select (reason) on public.moderation_actions from authenticated;

-- --- grants -------------------------------------------------------------------------------------------
revoke all on function moderation.review_on_media_restore() from public, anon, authenticated;

revoke all on function
  console.cases_list(moderation.case_kind, moderation.lane, text, uuid, integer),
  console.case_take(uuid),
  console.case_release(uuid),
  console.case_get(uuid),
  console.case_message_context(uuid, integer, text),
  console.case_reveal_reporter(uuid, text),
  console.case_decide(uuid, jsonb),
  console.appeal_decide(uuid, text, public.moderation_penalty_type, text),
  console.legal_hold_set(text, uuid, text),
  console.legal_hold_release(uuid, text),
  console.authority_report_record(uuid, text, date, text, text),
  console.user_get(uuid),
  console.user_search(text),
  console.case_note(uuid, text),
  console.audit_list(uuid, text, text, text, bigint, integer, timestamptz, timestamptz)
  from public, anon;
grant execute on function
  console.cases_list(moderation.case_kind, moderation.lane, text, uuid, integer),
  console.case_take(uuid),
  console.case_release(uuid),
  console.case_get(uuid),
  console.case_message_context(uuid, integer, text),
  console.case_reveal_reporter(uuid, text),
  console.case_decide(uuid, jsonb),
  console.appeal_decide(uuid, text, public.moderation_penalty_type, text),
  console.legal_hold_set(text, uuid, text),
  console.legal_hold_release(uuid, text),
  console.authority_report_record(uuid, text, date, text, text),
  console.user_get(uuid),
  console.user_search(text),
  console.case_note(uuid, text),
  console.audit_list(uuid, text, text, text, bigint, integer, timestamptz, timestamptz)
  to authenticated;

revoke all on function public.my_account_restriction(), public.appeal_penalty(uuid, text) from public, anon;
grant execute on function public.my_account_restriction(), public.appeal_penalty(uuid, text)
  to authenticated, service_role;
