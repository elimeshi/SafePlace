-- ============================================================================
-- Phase 8b — abuse signals and pattern cases
--
-- Spec: docs/plans/phase-8-admin-portal.md §2 fork 21, §3.4, §4.2, §4.3,
-- §6 (aCases "patterns", aCasePattern), §7 Milestone 8b item 1; spec 07 §3.1,
-- §3.5; spec 09 §3.6.
--
-- Flags to admins, never automatic (fork 21). A nightly job,
-- moderation.run_abuse_signals(), computes per-user numbers into
-- moderation.abuse_signals (the latest row per user) and, when they cross the
-- abuse_* thresholds in moderation_config, opens ONE abuse_pattern conduct
-- case per user (never a second while one is open) whose `pattern` holds the
-- numbers and the thresholds they were judged against. It writes nothing else:
-- no status, no suspension, no strike, no content change. An admin then
-- dismisses the case, warns through the ladder, or opens a false-reporting
-- case (case_decide).
--
-- Signals, over the last abuse_window_days, counted from the opening of the
-- user's last resolved pattern case, so a decided pattern is not re-flagged
-- nightly on the reports it showed, while reports filed during it still count:
--   - reports filed and their outcomes (moderation.report_outcome): a report
--     case's resolution, or, for a contains_women report on media (no case,
--     fork 14), the reviewed media: sex level 0 is dismissed. A report
--     decided as a false report counts as dismissed. Crossing:
--     filed >= abuse_reports_filed_min, decided >= abuse_decided_min and
--     dismissed / decided >= abuse_dismissed_ratio_min, the ratio unrounded
--     (mirror of abuseSignalsCross; rounding is for display only).
--   - message requests sent (09 §3.6): wired, off while
--     abuse_message_requests_min is null (Phase 7 turns it on).
--   - users reported and the most reports on one user: shown, never a
--     threshold. Reports RECEIVED are never a signal (07 §3.1: no numeric
--     threshold on reports about a person).
--
-- cases_list gains `pattern` (abuse_pattern rows only, numbers) and
-- `sla_state`; case_get gains `pattern_reports` (the subject's last 10 DECIDED
-- reports filed inside the pattern's window [since, case opened]: Jerusalem
-- day, whom (never for a message), category, outcome), `pattern_reports_pending`
-- (a count only) and `pattern_false_reporting` (the subject's open false-reporting cases and
-- active false_reporting strikes). case_decide takes dismiss, a
-- false_reporting ladder step or false_report on a pattern case. Each changed
-- console function is restated whole.
--
-- Report dates are the server's: a client cannot backdate or future-date a
-- report (or set its status) to slip out of, or keep re-entering, the window.
-- ============================================================================

-- --- thresholds ----------------------------------------------------------------
-- Defaults are the locked lab's (aCasePattern "הסף: 10", "הסף: 80%", 30 days).
alter table moderation.moderation_config
  -- At most a year: make_interval(days => ...) in the nightly job overflows on huge values.
  add column abuse_window_days integer not null default 30 check (abuse_window_days between 1 and 365),
  add column abuse_reports_filed_min integer not null default 10 check (abuse_reports_filed_min > 0),
  add column abuse_dismissed_ratio_min numeric(3, 2) not null default 0.80
    check (abuse_dismissed_ratio_min > 0 and abuse_dismissed_ratio_min <= 1),
  -- The ratio counts only once this many filed reports are decided (lead call).
  add column abuse_decided_min integer not null default 5 check (abuse_decided_min > 0),
  -- null: off until Phase 7 ships message requests.
  add column abuse_message_requests_min integer check (abuse_message_requests_min > 0),
  -- Decided reports are a subset of filed ones: a larger decided minimum is a misconfiguration.
  add constraint config_abuse_decided_le_filed check (abuse_decided_min <= abuse_reports_filed_min);

-- --- latest signals per user ---------------------------------------------------------
create table moderation.abuse_signals (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  computed_at timestamptz not null default now(),
  signals jsonb not null
);
alter table moderation.abuse_signals enable row level security;
revoke all on moderation.abuse_signals from public, anon, authenticated;
grant select, insert, update, delete on moderation.abuse_signals to service_role;

-- Never two open pattern cases for one user, even from overlapping runs.
create unique index uq_cases_open_pattern on moderation.conduct_cases (subject_user_id)
  where kind = 'abuse_pattern' and status <> 'resolved';

-- --- server-set report fields ---------------------------------------------------------
-- current_user is the caller's role here (not SECURITY DEFINER); service and
-- definer code keep what they set. Clients have no UPDATE on reports.
create function public.reports_server_fields()
  returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.created_at := now();
    new.status := 'pending_review';
  end if;
  return new;
end;
$$;
create trigger reports_server_fields before insert on public.reports
  for each row execute function public.reports_server_fields();

-- --- helpers -------------------------------------------------------------------------
-- One report's outcome: pending | dismissed | dismissed_no_women | false_report | upheld |
-- upheld_removed | unknown (its case and tasks are gone). A report case
-- decides it; a contains_women report on media has only review tasks, made in
-- the report's own transaction (same reporter, created_at and target).
create function moderation.report_outcome(r public.reports)
  returns text language sql stable set search_path = '' as $$
  select coalesce(
    (select case
              when c.status <> 'resolved' then 'pending'
              when c.resolution = 'dismissed' then 'dismissed'
              when c.resolution = 'false_report' then 'false_report'
              when c.resolution = 'content_removed'
                   or exists (select 1 from public.moderation_actions a
                               where a.case_id = c.id and (a.content_ref ->> 'removed')::boolean) then 'upheld_removed'
              else 'upheld'
            end
       from moderation.conduct_cases c where c.report_id = r.id),
    (select case
              when bool_or(t.status <> 'resolved') then 'pending'
              when bool_or(m.classification = 'removed') then 'upheld_removed'
              when bool_or(m.sex_level > 0) then 'upheld'
              else 'dismissed_no_women'
            end
       from moderation.review_queue t
       left join public.media_items m on m.id = t.media_item_id
      where t.reason = 'user_report' and t.reporter_id = r.reporter_id and t.created_at = r.created_at
        and t.report_category = r.category and r.target_id in (t.post_id, t.comment_id, t.message_id)
     having count(*) > 0),
    'unknown');
$$;

-- The user a report is about.
create function moderation.report_target_user(r public.reports)
  returns uuid language sql stable set search_path = '' as $$
  select case r.target_type
    when 'user' then r.target_id
    when 'post' then (select p.author_id from public.posts p where p.id = r.target_id)
    when 'comment' then (select x.author_id from public.comments x where x.id = r.target_id)
    when 'message' then (select m.sender_id from public.messages m where m.id = r.target_id)
  end;
$$;

-- A user's numbers since `since`. dismissed_ratio is over decided reports
-- (dismissed + upheld), null when none is decided.
create function moderation.user_abuse_signals(u uuid, since timestamptz)
  returns jsonb language sql stable set search_path = '' as $$
  with r as (
    select moderation.report_outcome(x) as outcome, moderation.report_target_user(x) as target
      from public.reports x where x.reporter_id = u and x.created_at >= since
  ), n as (
    select count(*)::int as filed,
           count(*) filter (where outcome like 'dismissed%' or outcome = 'false_report')::int as dismissed,
           count(*) filter (where outcome like 'upheld%')::int as upheld,
           count(distinct target)::int as users
      from r
  )
  select jsonb_build_object(
    'reports_filed', n.filed,
    'reports_dismissed', n.dismissed,
    'reports_upheld', n.upheld,
    'dismissed_ratio', n.dismissed::numeric / nullif(n.dismissed + n.upheld, 0),
    'users_reported', n.users,
    'top_user_reports', coalesce((select max(t.k) from (select count(*)::int as k from r where r.target is not null
                                                         group by r.target) t), 0),
    'message_requests_sent', (select count(*)::int from public.message_requests m
                               where m.sender_id = u and m.created_at >= since))
  from n;
$$;

-- Mirror of abuseSignalsCross (visibility-policy). t: {reports_filed_min,
-- decided_min, dismissed_ratio_min, message_requests_min | null}; decided =
-- reports_dismissed + reports_upheld.
create function moderation.abuse_signals_cross(s jsonb, t jsonb)
  returns boolean language sql immutable set search_path = '' as $$
  select coalesce((s ->> 'reports_filed')::int >= (t ->> 'reports_filed_min')::int
                  and (s ->> 'reports_dismissed')::int + (s ->> 'reports_upheld')::int >= (t ->> 'decided_min')::int
                  and (s ->> 'dismissed_ratio')::numeric >= (t ->> 'dismissed_ratio_min')::numeric, false)
      or coalesce((s ->> 'message_requests_sent')::int >= (t ->> 'message_requests_min')::int, false);
$$;

-- --- the nightly job ---------------------------------------------------------------------
-- Writes abuse_signals, conduct_cases (abuse_pattern only) and one audit row.
-- Nothing on the user. Returns the number of cases opened.
create function moderation.run_abuse_signals()
  returns integer language plpgsql security definer set search_path = '' as $$
declare
  cfg moderation.moderation_config := moderation.get_moderation_config();
  v_from timestamptz := now() - make_interval(days => cfg.abuse_window_days);
  v_t jsonb := jsonb_build_object(
    'reports_filed_min', cfg.abuse_reports_filed_min,
    'decided_min', cfg.abuse_decided_min,
    'dismissed_ratio_min', cfg.abuse_dismissed_ratio_min,
    'message_requests_min', cfg.abuse_message_requests_min);
  v_users integer := 0;
  v_cases uuid[] := '{}';
  v_since timestamptz;
  v_s jsonb;
  v_id uuid;
  u uuid;
begin
  delete from moderation.abuse_signals;
  for u in
    select x.reporter_id from public.reports x where x.created_at >= v_from
    union
    select m.sender_id from public.message_requests m where m.created_at >= v_from
  loop
    v_since := greatest(v_from, (select max(c.created_at) from moderation.conduct_cases c
                                  where c.subject_user_id = u and c.kind = 'abuse_pattern' and c.status = 'resolved'));
    v_s := moderation.user_abuse_signals(u, v_since)
           || jsonb_build_object('window_days', cfg.abuse_window_days, 'since', v_since);
    insert into moderation.abuse_signals (user_id, computed_at, signals) values (u, now(), v_s);
    v_users := v_users + 1;
    if moderation.abuse_signals_cross(v_s, v_t) then
      v_id := null;
      insert into moderation.conduct_cases (kind, subject_user_id, pattern)
      values ('abuse_pattern', u, v_s || jsonb_build_object('thresholds', v_t))
      on conflict (subject_user_id) where kind = 'abuse_pattern' and status <> 'resolved' do nothing
      returning id into v_id;
      if v_id is not null then
        v_cases := v_cases || v_id;
      end if;
    end if;
  end loop;
  perform moderation.audit(null, 'system', 'abuse_signals.run', 'abuse_signals', null,
                           jsonb_build_object('users', v_users, 'cases_opened', to_jsonb(v_cases), 'thresholds', v_t),
                           null);
  return cardinality(v_cases);
end;
$$;

-- --- cases_list: + pattern (numbers, abuse_pattern rows only), + sla_state ----------------------
-- The return type changes, so the function is dropped and created again.
-- sla_state (open rows; null once resolved) is dash_ops's: stored pauses and
-- sla_at_risk_ratio (moderation.sla_state, migration 20261201100100).
drop function console.cases_list(moderation.case_kind, moderation.lane, text, uuid, integer);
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
  excerpt text, audience text, sibling_count integer, taken_by_name text, prohibited_group text,
  pattern jsonb, sla_state text
) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_ratio numeric := (select k.sla_at_risk_ratio from moderation.moderation_config k);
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
         (select d.prohibited_group from moderation.media_decisions d where d.id = c.media_decision_id),
         case when c.kind = 'abuse_pattern' then c.pattern end,
         case when c.status <> 'resolved' then moderation.sla_state(c.created_at, c.sla_due_at, now(), v_ratio) end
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

-- --- case_get: + pattern_reports ------------------------------------------------------
-- adminCaseView plus what the screens need: report data, the prohibited
-- verdict, the appealed action, sibling open reports on the same target (§10
-- q1), the subject's history summary (numbers and the last 3 decisions,
-- never lists of people), the configured ladder and the case notes.
-- A pattern case also lists the subject's last 10 decided reports filed
-- (day, the reported user's name, category, outcome): the reports are the
-- subject's own conduct, and whom they target is the pattern (lab
-- aCasePattern). Mirror of adminCaseView's patternReports. Each row names the
-- reporter of a report case the admin can open, so:
--   - a day, never a time: a timestamp would match the report case's created_at;
--   - pending reports are a count only: their open cases are in the admin's list;
--   - no name for a message's sender, the other party of a private conversation;
--   - the call is logged as a reporter reveal of the report cases shown.
create or replace function console.case_get(p_case_id uuid)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c moderation.conduct_cases;
  v_content jsonb;
  v_out jsonb;
  v_pending integer;
  v_reports jsonb;
  v_shown uuid[];
begin
  perform staff.require('admin');
  select * into c from moderation.conduct_cases x where x.id = p_case_id;
  if c.id is null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  v_content := moderation.case_content(c);

  if c.kind = 'abuse_pattern' then
    with w as (
      select x, moderation.report_outcome(x) as outcome
        from public.reports x
       where x.reporter_id = c.subject_user_id
         and x.created_at >= coalesce((c.pattern ->> 'since')::timestamptz, '-infinity')
         and x.created_at <= c.created_at
    ), d as (
      select (w.x).id, (w.x).created_at, (w.x).category, (w.x).target_type,
             moderation.report_target_user(w.x) as target_user, w.outcome
        from w where w.outcome <> 'pending'
       order by (w.x).created_at desc, (w.x).id limit 10
    )
    select (select count(*)::int from w where w.outcome = 'pending'),
           coalesce((select jsonb_agg(jsonb_build_object(
                       'day', (d.created_at at time zone 'Asia/Jerusalem')::date, 'category', d.category,
                       'target_name', case when d.target_type <> 'message' then
                                        (select t.display_name from public.profiles t where t.id = d.target_user) end,
                       'outcome', d.outcome) order by d.created_at desc, d.id) from d), '[]'::jsonb),
           (select coalesce(array_agg(k.id order by k.id), '{}') from d join moderation.conduct_cases k on k.report_id = d.id)
      into v_pending, v_reports, v_shown;
  end if;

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
    'pattern_reports', v_reports,
    'pattern_reports_pending', v_pending,
    'pattern_false_reporting', case when c.kind = 'abuse_pattern' then jsonb_build_object(
      'open_cases', (select count(*)::int from moderation.conduct_cases o
                      where o.subject_user_id = c.subject_user_id and o.kind = 'report'
                        and o.report_category = 'false_reporting' and o.status <> 'resolved'),
      'active_strikes', (select count(*)::int from public.moderation_actions a
                          where a.target_user_id = c.subject_user_id and a.rule_key = 'false_reporting'
                            and a.strike_expires_at > now() and a.appeal_status <> 'overturned')) end,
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
  if c.kind = 'abuse_pattern' then
    perform moderation.audit(auth.uid(), staff.current_role()::text, 'case.reveal_reporter', 'case', c.id::text,
                             jsonb_build_object('report_cases', to_jsonb(v_shown)), 'abuse pattern review');
  end if;
  return v_out;
end;
$$;

-- --- case_decide: pattern cases ------------------------------------------------------
-- p_decision: {type, rule_key?, penalty?, reason?, confirm_name?, remove_content?,
-- counts_as_strike?, authority?: {agency, reported_on, reference, note?},
-- also_resolve?: uuid[], media_ids?: uuid[], urgent?: bool}. See §3.4 and the
-- signature list in the Task 8 report.
-- A pattern case (fork 21) takes dismiss, a ladder step under false_reporting
-- (the proposal; lower needs a reason, a ban the typed name, as everywhere) or false_report, which opens a
-- false_reporting report case against the pattern's subject. The subject is
-- already named on a pattern case, so no reveal is logged for it.
create or replace function console.case_decide(p_case_id uuid, p_decision jsonb)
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
  if c.kind = 'abuse_pattern' and (v_type not in ('dismiss', 'ladder', 'false_report')
                                   or (v_type = 'ladder' and (p_decision ->> 'rule_key') is distinct from 'false_reporting')) then
    raise exception 'a pattern case takes dismiss, a false_reporting ladder step or false_report' using errcode = '22023';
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

  if v_type = 'false_report' and not ((c.kind = 'report' and c.reporter_id is not null)
                                      or (c.kind = 'abuse_pattern' and c.subject_user_id is not null)) then
    raise exception 'false_report needs a report case with a reporter, or a pattern case' using errcode = '22023';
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
    -- (1) Every permanent ban, ladder or direct.
    if v_penalty = 'permanent_ban' and (p_decision ->> 'confirm_name') is distinct from v_subject.display_name then
      raise exception 'a permanent ban needs the user''s display name typed exactly' using errcode = '22023';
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
  if v_type = 'false_report' and c.kind = 'abuse_pattern' then
    insert into moderation.conduct_cases (kind, subject_user_id, report_category, pattern)
    values ('report', c.subject_user_id, 'false_reporting', jsonb_build_object('abuse_pattern_case', c.id))
    returning id into v_new_case;
  elsif v_type = 'false_report' then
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

-- --- grants ----------------------------------------------------------------------------------
revoke all on function public.reports_server_fields() from public, anon, authenticated;
revoke all on function
  moderation.report_outcome(public.reports),
  moderation.report_target_user(public.reports),
  moderation.user_abuse_signals(uuid, timestamptz),
  moderation.abuse_signals_cross(jsonb, jsonb),
  moderation.run_abuse_signals()
  from public, anon, authenticated;
grant execute on function moderation.run_abuse_signals(), moderation.abuse_signals_cross(jsonb, jsonb) to service_role;
revoke all on function
  console.cases_list(moderation.case_kind, moderation.lane, text, uuid, integer),
  console.case_get(uuid),
  console.case_decide(uuid, jsonb)
  from public, anon;
grant execute on function
  console.cases_list(moderation.case_kind, moderation.lane, text, uuid, integer),
  console.case_get(uuid),
  console.case_decide(uuid, jsonb)
  to authenticated;

-- Nightly, guarded as the purges in 20261122100300_moderation_console.sql.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('run-abuse-signals', '13 1 * * *', 'select moderation.run_abuse_signals()');
  end if;
exception when others then
  raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end;
$$;
