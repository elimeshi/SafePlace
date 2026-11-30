-- ============================================================================
-- Phase 8b — console dashboards: ops, reviewer stats, classifier health and
-- the per-upload classification log
--
-- Spec: docs/plans/phase-8-admin-portal.md §2 forks 18 and 26, §3.2 (dashboards:
-- admin and senior admin), §3.6 (SLA), §4.2 (8b block), §6 (aDashboard,
-- aReviewers, aClassifier); ADR 0011 (score retention).
--
-- SQL aggregates over data already stored (fork 18): no new instrumentation,
-- no behavioural analytics. Every function calls `perform staff.require('admin')`
-- first and writes one moderation.audit_log row. Outputs are numbers, staff
-- names (reviewer stats) and, in the classification log, metadata only: media
-- id, provider/model, verdict, confidence, levels, outcome and timing. Never a
-- storage path, an image, user content text, or a list of a user's followers
-- or members (invariant #5 holds for staff too).
--
-- Reviewer stats are passive (fork 26): no sampling, nothing a reviewer does
-- differently. "Active hours" are the distinct clock hours with any review-area
-- audit entry; "agreement with the AI" counts only decisions made without
-- seeing the AI's answer (blind and blind_then_feedback).
--
-- Escalation (lead decision, 8b): the score row now records the escalation
-- model's id when the pipeline re-asked it (ADR 0018 §6), so the classifier
-- screen counts escalations and the cost estimate counts their calls. Token
-- usage is still not stored: cost is model calls × moderation_config.price_per_1k,
-- seeded for the primary model from the Phase F eval ($0.164 per 1,000 Haiku 5.5
-- images, docs/plans/classifier-cascade.md); a model without a price is
-- reported as unpriced calls.
--
-- Days are Jerusalem calendar days. A range of N days runs from midnight
-- N-1 days ago to now.
-- ============================================================================

-- --- escalation on the score row ---------------------------------------------------
alter table moderation.classification_scores add column escalated_model_id text;
comment on column moderation.classification_scores.escalated_model_id is
  'The escalation model that re-asked the primary''s undecided groups (ADR 0018 §6); null when not escalated.';

update moderation.moderation_config
   set price_per_1k = jsonb_build_object('claude-haiku-5-5', 0.164) || price_per_1k;

-- 20261122100350_enforcement_hardening.sql body (the latest definition) plus
-- p_escalated_model_id written to the score row. Dropped and re-created: a
-- second overload would make the pipeline's named-argument call ambiguous.
drop function moderation.complete_classification_job(
  uuid, public.media_classification, text, text, text, numeric, numeric, jsonb, moderation.review_reason, jsonb, text, text);

create function moderation.complete_classification_job(
  p_media_item_id uuid,
  p_classification public.media_classification,
  p_provider text,
  p_model_id text,
  p_verdict text,
  p_confidence numeric,
  p_woman_probability numeric,
  p_levels jsonb,
  p_review_reason moderation.review_reason default null,
  p_ai_levels jsonb default null,
  p_content_sha256 text default null,
  p_content_dhash text default null,
  p_escalated_model_id text default null
) returns void language plpgsql set search_path = '' as $$
declare
  v_transitioned integer;
  v_updated integer;
begin
  update moderation.classification_jobs
     set state = 'done',
         locked_at = null,
         locked_by = null,
         last_error = null,
         updated_at = now()
   where media_item_id = p_media_item_id
     and state <> 'done';
  get diagnostics v_transitioned = row_count;
  if v_transitioned = 0 then
    return;  -- already completed; a replay must not re-decide anything
  end if;

  if p_classification in ('general', 'contains_women') and p_levels is null then
    raise exception 'a resolved classification must carry levels';
  end if;

  update public.media_items
     set classification   = p_classification,
         classified_at    = now(),
         sex_level        = (p_levels->>'sex')::smallint,
         violence_level   = (p_levels->>'violence')::smallint,
         religion_level   = (p_levels->>'religion')::smallint,
         addictions_level = (p_levels->>'addictions')::smallint,
         content_sha256   = p_content_sha256,
         content_dhash    = p_content_dhash
   where id = p_media_item_id
     and classification = 'unclassified';
  get diagnostics v_updated = row_count;

  if p_classification = 'removed' and v_updated > 0 then
    insert into moderation.media_decisions (
      media_item_id, reviewer_id, levels, prohibited_group, previous_classification, propagated_from
    )
    select p_media_item_id, d.reviewer_id, d.levels, d.prohibited_group, 'unclassified', d.id
      from moderation.media_decisions d
     where p_provider = 'dedupe'
       and d.media_item_id = substring(p_model_id from '^copy:(.+)$')::uuid
     order by d.created_at desc
     limit 1;
    if not found then
      raise exception 'removed is only copied from a decided source';
    end if;
  end if;

  insert into moderation.classification_scores (
    media_item_id, provider, model_id, verdict, confidence,
    woman_probability, resolved_classification, levels, escalated_model_id
  ) values (
    p_media_item_id, p_provider, p_model_id, p_verdict, p_confidence,
    p_woman_probability, p_classification, coalesce(p_levels, p_ai_levels), nullif(btrim(p_escalated_model_id), '')
  );

  if p_classification = 'pending_review' then
    insert into moderation.review_queue (media_item_id, reason, ai_levels, post_id, comment_id, message_id, subject_user_id)
    select p_media_item_id, coalesce(p_review_reason, 'ai_medium_confidence'), p_ai_levels,
           m.post_id, m.comment_id, m.message_id, m.uploader_id
      from public.media_items m
     where m.id = p_media_item_id
    on conflict do nothing;
  end if;
end;
$$;

revoke all on function moderation.complete_classification_job(
  uuid, public.media_classification, text, text, text, numeric, numeric, jsonb, moderation.review_reason, jsonb, text, text, text)
  from public, anon, authenticated;
grant execute on function moderation.complete_classification_job(
  uuid, public.media_classification, text, text, text, numeric, numeric, jsonb, moderation.review_reason, jsonb, text, text, text)
  to service_role;

-- --- SLA state with pauses (SQL mirror of slaState in visibility-policy) -------
-- Working seconds in [from, to): wall time minus the union of the pause windows.
create function moderation.sla_working_seconds(p_from timestamptz, p_to timestamptz)
  returns numeric language sql stable set search_path = '' as $$
  with w as (
    select greatest(p.starts_at, p_from) as s, least(p.ends_at, p_to) as e
      from moderation.sla_pauses p
     where p.starts_at < p_to and p.ends_at > p_from
  ), m as (
    select w.s, w.e, max(w.e) over (order by w.s, w.e rows between unbounded preceding and 1 preceding) as prev_e
      from w
  ), g as (
    select m.s, m.e, sum(case when m.prev_e >= m.s then 0 else 1 end) over (order by m.s, m.e) as grp
      from m
  ), islands as (
    select min(g.s) as s, max(g.e) as e from g group by g.grp
  )
  select case when p_to <= p_from then 0
              else extract(epoch from p_to - p_from)
                   - coalesce((select sum(extract(epoch from i.e - i.s)) from islands i), 0)
         end;
$$;

-- Late at the deadline; at risk once `ratio` of the working window has elapsed.
create function moderation.sla_state(p_created timestamptz, p_due timestamptz, p_now timestamptz, p_ratio numeric)
  returns text language sql stable set search_path = '' as $$
  select case
    when p_now >= p_due then 'late'
    when moderation.sla_working_seconds(p_created, p_now)
         >= p_ratio * moderation.sla_working_seconds(p_created, p_due) then 'risk'
    else 'ok'
  end;
$$;

-- Start of an N-day range: Jerusalem midnight N-1 days ago.
create function moderation.dash_since(p_days integer)
  returns timestamptz language sql stable set search_path = '' as $$
  select (((now() at time zone 'Asia/Jerusalem')::date - (p_days - 1))::timestamp at time zone 'Asia/Jerusalem');
$$;

-- Did a reviewer's decision match the AI's answer? Compared on the groups the
-- AI gave a number for; a prohibited verdict matches a level 3 in that group
-- (not comparable when the AI was uncertain in that group).
-- Null when there is nothing to compare (no AI answer, or uncertain everywhere).
create function moderation.agrees_with_ai(p_levels jsonb, p_group text, p_ai jsonb)
  returns boolean language sql immutable set search_path = '' as $$
  select case
    when p_ai is null or jsonb_typeof(p_ai) <> 'object' then null
    when not exists (select 1 from jsonb_each(p_ai) e where jsonb_typeof(e.value) = 'number') then null
    when p_group is not null then
      case when jsonb_typeof(p_ai -> p_group) = 'number' then p_ai -> p_group = '3'::jsonb end
    else not exists (
      select 1 from jsonb_each(p_ai) e
       where jsonb_typeof(e.value) = 'number' and (p_levels -> e.key) is distinct from e.value)
  end;
$$;

-- --- console.dash_ops --------------------------------------------------------------------
-- Live queue state per lane (tasks and cases together), stuck tasks, worker
-- lag (median enqueue → verdict over the last 24 hours, open jobs counted at
-- their current age), and 30 daily rows (oldest first) the screen sums for its
-- range: intake per lane, SLA [met, due] per lane, signups, posts, reports.
-- An item counts toward SLA on the day it was resolved, or on its deadline
-- once that passed unresolved.
create function console.dash_ops()
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_ratio numeric := (select k.sla_at_risk_ratio from moderation.moderation_config k);
  v_from timestamptz := moderation.dash_since(30);
  v_month timestamptz := (date_trunc('month', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem');
  v jsonb;
begin
  perform staff.require('admin');
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'dash.ops', null, null, null, null);

  with items as (
    select q.lane, q.status, q.created_at, q.sla_due_at, q.resolved_at, q.stuck, false as needs_senior
      from moderation.review_queue q
    union all
    select c.lane, c.status, c.created_at, c.sla_due_at, c.resolved_at, false,
           coalesce(c.kind = 'penalty_appeal' and a.penalty_type = 'permanent_ban', false)
      from moderation.conduct_cases c
      left join public.moderation_actions a on a.id = c.appeal_action_id
  ), open_items as (
    select i.*, moderation.sla_state(i.created_at, i.sla_due_at, v_now, v_ratio) as st
      from items i where i.status <> 'resolved'
  ), lanes as (
    select l.lane,
           jsonb_build_object(
             'open', count(o.lane),
             'late', count(o.lane) filter (where o.st = 'late'),
             'risk', count(o.lane) filter (where o.st = 'risk'),
             'avg_wait_s', round(extract(epoch from avg(v_now - o.created_at))),
             'needs_senior', count(o.lane) filter (where o.needs_senior)
           ) as j
      from unnest(enum_range(null::moderation.lane)) as l (lane)
      left join open_items o on o.lane = l.lane
     group by l.lane
  ), intake as (
    select (i.created_at at time zone 'Asia/Jerusalem')::date as day, i.lane, count(*) as n
      from items i where i.created_at >= v_from group by 1, 2
  ), sla as (
    select (coalesce(i.resolved_at, i.sla_due_at) at time zone 'Asia/Jerusalem')::date as day, i.lane,
           count(*) filter (where i.resolved_at <= i.sla_due_at) as met, count(*) as due
      from items i
     where coalesce(i.resolved_at, i.sla_due_at) >= v_from
       and (i.resolved_at is not null or i.sla_due_at <= v_now)
     group by 1, 2
  ), platform as (
    select x.k, (x.at at time zone 'Asia/Jerusalem')::date as day, count(*) as n
      from (select 'signups' as k, p.created_at as at from public.profiles p where p.created_at >= v_from
            -- Published posts only, on the day they were published (drafts are author-only).
            union all select 'posts', p.published_at from public.posts p where p.status = 'published' and p.published_at >= v_from
            union all select 'reports', r.created_at from public.reports r where r.created_at >= v_from) x
     group by 1, 2
  ), days as (
    select d::date as day
      from generate_series(v_from at time zone 'Asia/Jerusalem', v_now at time zone 'Asia/Jerusalem', interval '1 day') d
  ), calls as (
    -- One primary call per model-classified upload, plus one escalation call when re-asked.
    -- The offline stub (development) costs nothing.
    select x.model, x.escalation, count(*) as n, (k.price_per_1k ->> x.model)::numeric as price
      from (select s.model_id as model, false as escalation
              from moderation.classification_scores s
             where s.created_at >= v_month and s.provider not in ('dedupe', 'stub') and s.verdict in ('levels', 'refused')
            union all
            select s.escalated_model_id, true
              from moderation.classification_scores s
             where s.created_at >= v_month and s.provider <> 'stub' and s.escalated_model_id is not null) x
     cross join moderation.moderation_config k
     group by x.model, x.escalation, k.price_per_1k
  )
  select jsonb_build_object(
    'now', v_now,
    'lanes', (select jsonb_object_agg(l.lane, l.j) from lanes l),
    'stuck', (select count(*) from moderation.review_queue q where q.status <> 'resolved' and q.stuck),
    'worker_lag_s', (
      select round(percentile_cont(0.5) within group (
               order by extract(epoch from (case when j.state in ('done', 'failed') then j.updated_at else v_now end) - j.created_at)
             )::numeric, 1)
        from moderation.classification_jobs j where j.created_at >= v_now - interval '24 hours'),
    'users', (select count(*) from public.profiles),
    'days', (
      select jsonb_agg(jsonb_build_object(
               'day', d.day,
               'intake', (select coalesce(jsonb_object_agg(x.lane, x.n), '{}') from intake x where x.day = d.day),
               'sla', (select coalesce(jsonb_object_agg(x.lane, jsonb_build_array(x.met, x.due)), '{}') from sla x where x.day = d.day),
               'signups', coalesce((select x.n from platform x where x.day = d.day and x.k = 'signups'), 0),
               'posts', coalesce((select x.n from platform x where x.day = d.day and x.k = 'posts'), 0),
               'reports', coalesce((select x.n from platform x where x.day = d.day and x.k = 'reports'), 0)
             ) order by d.day)
        from days d),
    -- usd covers priced calls only; `unpriced` counts the calls of models without a price.
    'cost', (select jsonb_build_object(
               'calls', coalesce(sum(c.n) filter (where not c.escalation), 0),
               'escalations', coalesce(sum(c.n) filter (where c.escalation), 0),
               'usd', coalesce(round(sum(c.n * c.price) / 1000, 2), 0),
               'unpriced', coalesce(sum(c.n) filter (where c.price is null), 0))
               from calls c)
  ) into v;
  return v;
end;
$$;

-- --- console.dash_reviewers(days) ------------------------------------------------------------
-- One row per member with the reviewer role: active, or with review activity in
-- the range. Admins working in the review area are not listed. Decisions
-- exclude copies a decision propagated to (fork 19).
create function console.dash_reviewers(p_days integer)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from timestamptz;
  v jsonb;
begin
  perform staff.require('admin');
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'days must be 1, 7 or 30' using errcode = '22023';
  end if;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'dash.reviewers', null, null,
                           jsonb_build_object('days', p_days), null);
  v_from := moderation.dash_since(p_days);

  with d as (
    select x.*,
           case when x.ai_mode in ('blind', 'blind_then_feedback')
                then moderation.agrees_with_ai(x.levels, x.prohibited_group, x.ai_levels) end as agrees
      from moderation.media_decisions x
     where x.created_at >= v_from and x.propagated_from is null
  ), people as (
    select m.user_id from staff.members m
     where m.role = 'reviewer'
       and (m.active
            or exists (select 1 from d where d.reviewer_id = m.user_id)
            or exists (select 1 from moderation.review_skips s where s.reviewer_id = m.user_id and s.created_at >= v_from))
  ), stats as (
    select jsonb_build_object(
      'id', p.user_id,
      'name', moderation.staff_name(p.user_id),
      'active_hours', (select count(distinct date_trunc('hour', a.at)) from moderation.audit_log a
                        where a.actor_id = p.user_id and a.at >= v_from
                          and a.action like 'review.%' and a.action <> 'review.enter'),
      'decisions', (select count(*) from d where d.reviewer_id = p.user_id),
      'skips', (select count(*) from moderation.review_skips s where s.reviewer_id = p.user_id and s.created_at >= v_from),
      'agree', (select count(*) from d where d.reviewer_id = p.user_id and d.agrees),
      'agree_of', (select count(*) from d where d.reviewer_id = p.user_id and d.agrees is not null),
      'changed_on_appeal', (
        select count(*) from d
         where d.reviewer_id = p.user_id
           and exists (
             select 1 from moderation.media_decisions d2
               join moderation.review_queue q on q.id = d2.task_id
              where d2.media_item_id = d.media_item_id and q.reason = 'ai_classification_appeal'
                and d2.created_at > d.created_at and d2.propagated_from is null
                and (d2.levels is distinct from d.levels or d2.prohibited_group is distinct from d.prohibited_group))),
      'prohibited', (select count(*) from d where d.reviewer_id = p.user_id and d.prohibited_group is not null)
    ) as r
      from people p
  )
  select jsonb_build_object(
    'ai_mode', (select k.ai_answer_mode from moderation.moderation_config k),
    'rows', coalesce((select jsonb_agg(x.r order by (x.r ->> 'decisions')::int desc, x.r ->> 'name') from stats x), '[]')
  ) into v;
  return v;
end;
$$;

-- --- console.dash_classifier(days) ---------------------------------------------------------------
-- Counts the screen turns into rates. `total` and `dedupe` cover every score
-- row (the dedupe hit rate); `model` is the rows a model answered (not dedupe,
-- not unsupported media), the base of the escalation, human, refusal and
-- per-group rates. Per group: the level the score row recorded (resolved
-- levels, or the model's raw answer for an item sent to a human).
-- Latency: job enqueued → verdict written.
create function console.dash_classifier(p_days integer)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_from timestamptz;
  v jsonb;
begin
  perform staff.require('admin');
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'days must be 1, 7 or 30' using errcode = '22023';
  end if;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'dash.classifier', null, null,
                           jsonb_build_object('days', p_days), null);
  v_from := moderation.dash_since(p_days);

  with s as (
    select x.*, j.created_at as job_at
      from moderation.classification_scores x
      left join moderation.classification_jobs j on j.media_item_id = x.media_item_id
     where x.created_at >= v_from and x.expires_at > now()
  ), sm as (
    select * from s where s.provider <> 'dedupe' and s.verdict in ('levels', 'refused')
  ), g as (
    select e.key as grp,
           jsonb_build_object(
             'n', count(*),
             'l0', count(*) filter (where e.value = '0'::jsonb),
             'l12', count(*) filter (where e.value in ('1'::jsonb, '2'::jsonb)),
             'uncertain', count(*) filter (where e.value = '"uncertain"'::jsonb),
             'l3', count(*) filter (where e.value = '3'::jsonb)
           ) as j
      from sm, jsonb_each(case when jsonb_typeof(sm.levels) = 'object' then sm.levels else '{}' end) e
     where e.key in ('sex', 'violence', 'religion', 'addictions')
     group by e.key
  )
  select jsonb_build_object(
    'total', (select count(*) from s),
    'dedupe', (select count(*) from s where s.provider = 'dedupe'),
    'model', (select count(*) from sm),
    'human', (select count(*) from sm where sm.resolved_classification = 'pending_review'),
    'refused', (select count(*) from sm where sm.verdict = 'refused'),
    'escalated', (select count(*) from sm where sm.escalated_model_id is not null),
    'median_latency_s', (select round(percentile_cont(0.5) within group (order by extract(epoch from s.created_at - s.job_at))::numeric, 2)
                           from s where s.job_at is not null),
    'groups', coalesce((select jsonb_object_agg(g.grp, g.j) from g), '{}')
  ) into v;
  return v;
end;
$$;

-- --- console.classification_log(before, limit) ----------------------------------------------------
-- Newest first, keyset on (at, id): pass the last row's `at` and `id` for the
-- next page (`p_before` alone pages by time only). Metadata only (ADR 0011): no
-- woman probability, no storage path, no image. A dedupe row names its source
-- copy; an escalated row names both models.
create function console.classification_log(
  p_before timestamptz default null, p_limit integer default 50, p_before_id uuid default null
) returns table (
    id uuid, at timestamptz, media_item_id uuid, provider text, model_id text, escalated_model_id text,
    copy_of uuid, verdict text, confidence double precision, levels jsonb,
    outcome public.media_classification, latency_ms bigint
  ) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform staff.require('admin');
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'dash.classification_log', null, null,
                           jsonb_build_object('before', p_before, 'before_id', p_before_id, 'limit', p_limit), null);
  return query
  select s.id, s.created_at, s.media_item_id, s.provider,
         case when s.provider = 'dedupe' then null else s.model_id end,
         s.escalated_model_id,
         case when s.provider = 'dedupe' then substring(s.model_id from '^copy:([0-9a-f-]{36})$')::uuid end,
         s.verdict, s.confidence::float8, s.levels, s.resolved_classification,
         (extract(epoch from s.created_at - j.created_at) * 1000)::bigint
    from moderation.classification_scores s
    left join moderation.classification_jobs j on j.media_item_id = s.media_item_id
   where s.expires_at > now()
     and (p_before is null
          or s.created_at < p_before
          or (p_before_id is not null and s.created_at = p_before and s.id < p_before_id))
   order by s.created_at desc, s.id desc
   limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

-- --- indexes for the range scans above ---------------------------------------------------------
create index if not exists idx_scores_created on moderation.classification_scores (created_at desc, id);
create index if not exists idx_jobs_created on moderation.classification_jobs (created_at);
create index if not exists idx_profiles_created on public.profiles (created_at);
create index if not exists idx_reports_created on public.reports (created_at);

-- --- grants ------------------------------------------------------------------------------------------
revoke all on function
  moderation.sla_working_seconds(timestamptz, timestamptz),
  moderation.sla_state(timestamptz, timestamptz, timestamptz, numeric),
  moderation.dash_since(integer),
  moderation.agrees_with_ai(jsonb, text, jsonb)
  from public, anon, authenticated;

revoke all on function
  console.dash_ops(),
  console.dash_reviewers(integer),
  console.dash_classifier(integer),
  console.classification_log(timestamptz, integer, uuid)
  from public, anon;
grant execute on function
  console.dash_ops(),
  console.dash_reviewers(integer),
  console.dash_classifier(integer),
  console.classification_log(timestamptz, integer, uuid)
  to authenticated;
