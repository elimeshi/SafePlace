-- ============================================================================
-- Phase 8a — moderation console tables, report routing v2, SLA
--
-- Spec: docs/plans/phase-8-admin-portal.md §3.1, §3.3–3.6, §4.3, §10 q4/q7;
-- ADRs 0022 (tasks vs cases), 0023 (ladder, SLA), 0024 (removed media, legal
-- hold, audit log).
--
-- Two kinds of staff work:
--   - media tasks: moderation.review_queue (existing), decided by reviewers;
--   - conduct cases: moderation.conduct_cases (new), decided by admins, who
--     never see media.
-- Every task and case carries a lane and an SLA deadline set once, at creation,
-- by moderation.sla_due, which skips the Shabbat / Yom Tov windows in
-- moderation.sla_pauses (SQL mirror of slaDue in visibility-policy).
--
-- Lane and SLA are filled by a BEFORE INSERT trigger when the inserter leaves
-- them null, so the pipeline writers (complete_classification_job,
-- fail_classification_job, appeal_classification) are not re-created: every
-- insert path gets the default lane (urgent for ai_prohibited_content /
-- ai_refusal, else images) without a copy of its body here.
--
-- Rules: ONE key `prohibited_media` replaces the plan table's
-- prohibited_media_sex / _violence / _religion. The group is already recorded
-- on moderation.media_decisions.prohibited_group, so a per-group rule key would
-- duplicate it and could disagree with it.
--
-- Everything in moderation stays service-role only. Staff reach it through
-- console.* SECURITY DEFINER functions (next migration), which run as the
-- owner, so no client role needs a grant on anything below.
-- ============================================================================

create type moderation.lane as enum ('urgent', 'images', 'standard', 'appeals');
create type moderation.case_kind as enum ('report', 'prohibited_media', 'abuse_pattern', 'penalty_appeal');

-- --- config (one row, like pipeline_config) ----------------------------------
create table moderation.moderation_config (
  id boolean primary key default true check (id),
  -- Whether a reviewer sees the AI's answer (plan §2 fork 9).
  ai_answer_mode text not null default 'blind_then_feedback'
    check (ai_answer_mode in ('blind', 'blind_then_feedback', 'shown')),
  claim_minutes integer not null default 10 check (claim_minutes > 0),
  case_lock_minutes integer not null default 30 check (case_lock_minutes > 0),
  sla_urgent_minutes integer not null default 60 check (sla_urgent_minutes > 0),
  sla_images_minutes integer not null default 240 check (sla_images_minutes > 0),
  sla_standard_minutes integer not null default 1440 check (sla_standard_minutes > 0),
  sla_appeals_minutes integer not null default 4320 check (sla_appeals_minutes > 0),
  sla_at_risk_ratio numeric(3, 2) not null default 0.75 check (sla_at_risk_ratio > 0 and sla_at_risk_ratio < 1),
  strike_days integer not null default 90 check (strike_days > 0),
  ladder text[] not null default '{warning,suspension_24h,suspension_7d,permanent_ban}'
    check (cardinality(ladder) > 0
           and ladder <@ array['warning', 'suspension_24h', 'suspension_7d', 'permanent_ban']),
  removed_media_hold_days integer not null default 90 check (removed_media_hold_days >= 0),
  audit_retention_days integer not null default 730 check (audit_retention_days > 0), -- placeholder, legal #31
  price_per_1k jsonb not null default '{}', -- cost estimate per model id
  updated_at timestamptz not null default now()
);
insert into moderation.moderation_config (id) values (true);

create function moderation.get_moderation_config()
  returns moderation.moderation_config
  language sql stable set search_path = '' as $$
  select * from moderation.moderation_config limit 1;
$$;

-- --- SLA ------------------------------------------------------------------------
-- Shabbat / Yom Tov windows (plan §10 q7), entered by a senior admin.
create table moderation.sla_pauses (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  label text
);
create index idx_sla_pauses_ends on moderation.sla_pauses (ends_at);

create function moderation.sla_minutes_for(p_lane moderation.lane)
  returns integer language sql stable set search_path = '' as $$
  select case p_lane
    when 'urgent' then c.sla_urgent_minutes
    when 'images' then c.sla_images_minutes
    when 'standard' then c.sla_standard_minutes
    when 'appeals' then c.sla_appeals_minutes
  end
  from moderation.moderation_config c;
$$;

-- Mirror of slaDue: `minutes` of working time after `created`, skipping pause
-- windows; created inside a pause, the clock starts at its end. Windows are
-- walked in start order; overlapping or nested ones need no explicit merge,
-- because a window ending at or before the cursor is skipped and one starting
-- at or before it only moves the cursor to its end.
create function moderation.sla_due(created timestamptz, minutes integer)
  returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_cursor timestamptz := created;
  v_remaining interval := make_interval(mins => minutes);
  w record;
begin
  for w in
    select p.starts_at, p.ends_at from moderation.sla_pauses p
     where p.ends_at > created
     order by p.starts_at, p.ends_at
  loop
    continue when w.ends_at <= v_cursor;
    if w.starts_at > v_cursor then
      exit when v_remaining <= w.starts_at - v_cursor;
      v_remaining := v_remaining - (w.starts_at - v_cursor);
    end if;
    v_cursor := w.ends_at;
  end loop;
  return v_cursor + v_remaining;
end;
$$;

-- --- rule catalogue (plan §3.4; names are Eli's accepted copy, §10 q4) -----------
create table moderation.rules (
  key text primary key,
  track text not null check (track in ('ladder', 'direct')),
  default_penalty text,
  name_he text not null,
  description_he text
);
insert into moderation.rules (key, track, default_penalty, name_he) values
  ('prohibited_media',         'ladder', 'strike', 'תוכן אסור'),
  ('harassment',               'ladder', 'strike', 'הטרדה'),
  ('spam',                     'ladder', 'strike', 'ספאם / פרסומי'),
  ('misinformation',           'ladder', 'strike', 'מידע שגוי'),
  ('false_reporting',          'ladder', 'strike', 'דיווח כוזב'),
  ('classifier_evasion',       'ladder', 'strike', 'עקיפת המסווג'),
  ('other_inappropriate',      'ladder', 'strike', 'התנהגות לא הולמת אחרת'),
  ('severe_harassment',        'direct', 'suspension_7d|permanent_ban', 'הטרדה חמורה'),
  ('physical_threat',          'direct', 'permanent_ban', 'איומים פיזיים'),
  ('minors_risk',              'direct', 'permanent_ban+legal_hold+authorities', 'סיכון לקטינים'),
  ('dangerous_misinformation', 'direct', 'content_removed+warning|suspension', 'מידע שגוי מסוכן');

-- --- media tasks ----------------------------------------------------------------------
-- Claims are derived (claimable when claimed_until is null or past); no sweeper.
alter table moderation.review_queue
  add column lane moderation.lane,
  add column sla_due_at timestamptz,
  add column claimed_by uuid references auth.users (id) on delete set null,
  add column claimed_until timestamptz,
  add column skip_count integer not null default 0 check (skip_count >= 0),
  add column stuck boolean generated always as (skip_count >= 2) stored,
  drop column assigned_to;

create table moderation.review_skips (
  task_id uuid not null references moderation.review_queue (id) on delete cascade,
  reviewer_id uuid not null references auth.users (id),
  reason text not null check (reason in ('need_other_opinion', 'personal_conflict', 'cannot_view')),
  created_at timestamptz not null default now(),
  primary key (task_id, reviewer_id)
);

-- One row per media item a decision touched, copies included, so an overturn
-- can restore the previous state. media_item_id and task_id survive the purge
-- of the media (set null): the decision history is what proves the removal.
create table moderation.media_decisions (
  id uuid primary key default gen_random_uuid(),
  media_item_id uuid references public.media_items (id) on delete set null,
  task_id uuid references moderation.review_queue (id) on delete set null,
  reviewer_id uuid not null references auth.users (id),
  levels jsonb,
  prohibited_group text check (prohibited_group in ('sex', 'violence', 'religion')),
  previous_classification public.media_classification,
  previous_levels jsonb,
  propagated_from uuid references moderation.media_decisions (id) on delete set null,
  ai_levels jsonb,
  ai_mode text check (ai_mode in ('blind', 'blind_then_feedback', 'shown')),
  created_at timestamptz not null default now(),
  constraint levels_or_prohibited check (num_nonnulls(levels, prohibited_group) = 1)
);
create index idx_media_decisions_media on moderation.media_decisions (media_item_id, reviewer_id);

-- --- conduct cases --------------------------------------------------------------------
-- Content FKs cascade (the case is about that content); people FKs set null so
-- the case and its history outlive an account.
create table moderation.conduct_cases (
  id uuid primary key default gen_random_uuid(),
  kind moderation.case_kind not null,
  lane moderation.lane not null,
  status moderation.review_status not null default 'pending',
  sla_due_at timestamptz not null,
  subject_user_id uuid references public.profiles (id) on delete set null,
  post_id uuid references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  media_decision_id uuid references moderation.media_decisions (id) on delete set null,
  report_id uuid references public.reports (id) on delete set null,
  report_category text,
  reporter_id uuid references public.profiles (id) on delete set null,
  reporter_note text,
  appeal_action_id uuid references public.moderation_actions (id) on delete cascade,
  appeal_note text,
  pattern jsonb, -- the abuse-signal numbers (8b)
  taken_by uuid references auth.users (id) on delete set null,
  taken_until timestamptz,
  resolution text,
  resolved_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index idx_cases_open on moderation.conduct_cases (sla_due_at) where status <> 'resolved';
create index idx_cases_subject on moderation.conduct_cases (subject_user_id);
create index idx_cases_post on moderation.conduct_cases (post_id);
create index idx_review_open_sla on moderation.review_queue (sla_due_at) where status <> 'resolved';

-- --- lane and SLA autofill --------------------------------------------------------------
-- Plan §3.6: urgent for ai_prohibited_content / ai_refusal, images for every
-- other task; appeals for penalty appeals, standard for every other case.
create function moderation.fill_lane_and_sla()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.lane is null then
    if tg_table_name = 'review_queue' then
      new.lane := case when new.reason in ('ai_prohibited_content', 'ai_refusal') then 'urgent' else 'images' end;
    else
      new.lane := case when new.kind = 'penalty_appeal' then 'appeals' else 'standard' end;
    end if;
  end if;
  new.sla_due_at := coalesce(new.sla_due_at, moderation.sla_due(new.created_at, moderation.sla_minutes_for(new.lane)));
  return new;
end;
$$;

create trigger review_queue_fill_lane_and_sla
  before insert on moderation.review_queue
  for each row execute function moderation.fill_lane_and_sla();
create trigger conduct_cases_fill_lane_and_sla
  before insert on moderation.conduct_cases
  for each row execute function moderation.fill_lane_and_sla();

-- Existing report items without media become conduct cases (plan §4.3; hosted
-- has no real users, so expect none).
insert into moderation.conduct_cases (
  kind, lane, status, subject_user_id, post_id, comment_id, message_id,
  report_category, reporter_id, reporter_note, resolution, created_at, resolved_at
)
select 'report',
       case when q.report_category = 'dangerous_content' and num_nonnulls(q.post_id, q.comment_id, q.message_id) > 0
            then 'urgent' else 'standard' end::moderation.lane,
       q.status, q.subject_user_id, q.post_id, q.comment_id, q.message_id,
       q.report_category, q.reporter_id, q.reporter_note, q.resolution, q.created_at, q.resolved_at
  from moderation.review_queue q
 where q.reason = 'user_report' and q.media_item_id is null;
delete from moderation.review_queue where reason = 'user_report' and media_item_id is null;

update moderation.review_queue
   set lane = case when reason in ('ai_prohibited_content', 'ai_refusal') then 'urgent' else 'images' end::moderation.lane;
update moderation.review_queue
   set sla_due_at = moderation.sla_due(created_at, moderation.sla_minutes_for(lane));
alter table moderation.review_queue
  alter column lane set not null,
  alter column sla_due_at set not null;

-- --- penalties ------------------------------------------------------------------------------
alter table public.moderation_actions
  add column case_id uuid references moderation.conduct_cases (id) on delete set null,
  add column rule_key text references moderation.rules (key),
  add column strike_expires_at timestamptz,
  add column ends_at timestamptz, -- suspension end
  add column content_ref jsonb,   -- what triggered it, for the user-facing detail
  add column appeal_note text,
  add column appeal_decided_at timestamptz,
  add column reduced_to_action_id uuid references public.moderation_actions (id) on delete set null;

-- --- legal holds and authorities (ADR 0024) ----------------------------------------------
-- An active hold freezes deletion: deleting its target sets the FK null, which
-- the check rejects unless the hold was released first. A released hold lets
-- the target go and keeps the record.
create table moderation.legal_holds (
  id uuid primary key default gen_random_uuid(),
  media_item_id uuid references public.media_items (id) on delete set null,
  post_id uuid references public.posts (id) on delete set null,
  comment_id uuid references public.comments (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  reason text not null,
  set_by uuid not null references auth.users (id),
  set_at timestamptz not null default now(),
  released_by uuid references auth.users (id),
  released_at timestamptz,
  constraint one_target check (
    num_nonnulls(media_item_id, post_id, comment_id, message_id, user_id) = 1
    or (released_at is not null and num_nonnulls(media_item_id, post_id, comment_id, message_id, user_id) = 0)
  ),
  constraint release_complete check ((released_by is null) = (released_at is null))
);

-- Recorded offline (the console sends nothing). The record outlives its case.
create table moderation.authority_reports (
  id uuid primary key default gen_random_uuid(),
  case_id uuid references moderation.conduct_cases (id) on delete set null,
  agency text not null,
  reported_on date not null,
  reference text,
  note text,
  recorded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

-- --- audit log (append-only) ----------------------------------------------------------------
-- actor_id has no FK: a log row must never be touched by a cascade.
create table moderation.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  action text not null,
  target_kind text,
  target_id text,
  detail jsonb,
  reason text
);
create index idx_audit_at on moderation.audit_log (at);
create index idx_audit_actor on moderation.audit_log (actor_id, at);
create index idx_audit_target on moderation.audit_log (target_kind, target_id);

-- Raises for every role, the owner included. The one exception is
-- purge_audit_log, which sets the transaction-local flag around its DELETE; no
-- other role holds DELETE on the table, so setting the flag opens nothing.
create function moderation.audit_log_append_only()
  returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('moderation.purging', true) = 'on' then
    return old;
  end if;
  raise exception 'moderation.audit_log is append-only' using errcode = '42501';
end;
$$;

create trigger audit_log_append_only
  before update or delete on moderation.audit_log
  for each row execute function moderation.audit_log_append_only();
create trigger audit_log_no_truncate
  before truncate on moderation.audit_log
  for each statement execute function moderation.audit_log_append_only();

create function moderation.audit(
  actor uuid, role text, action text, target_kind text, target_id text, detail jsonb, reason text
) returns bigint language sql security definer set search_path = '' as $$
  insert into moderation.audit_log (actor_id, actor_role, action, target_kind, target_id, detail, reason)
  values (audit.actor, audit.role, audit.action, audit.target_kind, audit.target_id, audit.detail, audit.reason)
  returning id;
$$;

-- --- report routing v2 (plan §3.5, ADR 0022) ---------------------------------------------------
-- Replaces 20260922000004_report_routing.sql. "Media of the target": a post's,
-- comment's or message's own media items that are resolved (general /
-- contains_women); a user target has none. A target whose media is all
-- unresolved or removed counts as without media, so the report still reaches
-- a human as a case.
-- No dedupe: one report is one case (and one task per media item). Collapsing
-- reports would turn volume into a signal (07 §3.1).
create or replace function moderation.enqueue_report_for_review()
  returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_post_id uuid;
  v_comment_id uuid;
  v_message_id uuid;
  v_subject_user_id uuid;
  v_media uuid[];
  v_dangerous boolean := new.category = 'dangerous_content';
begin
  case new.target_type
    when 'post' then
      v_post_id := new.target_id;
      select p.author_id into v_subject_user_id from public.posts p where p.id = new.target_id;
    when 'comment' then
      v_comment_id := new.target_id;
      select c.author_id into v_subject_user_id from public.comments c where c.id = new.target_id;
    when 'message' then
      v_message_id := new.target_id;
      select m.sender_id into v_subject_user_id from public.messages m where m.id = new.target_id;
    when 'user' then
      v_subject_user_id := new.target_id;
  end case;

  select coalesce(array_agg(m.id), '{}') into v_media
    from public.media_items m
   where m.classification in ('general', 'contains_women')
     and (m.post_id = v_post_id or m.comment_id = v_comment_id or m.message_id = v_message_id);

  if new.category in ('contains_women', 'dangerous_content') and cardinality(v_media) > 0 then
    insert into moderation.review_queue (
      reason, media_item_id, post_id, comment_id, message_id, subject_user_id,
      reporter_id, reporter_note, report_category, lane
    )
    select 'user_report', m.id, m.post_id, m.comment_id, m.message_id, m.uploader_id,
           new.reporter_id, new.free_text_explanation, new.category,
           case when v_dangerous then 'urgent' else 'images' end::moderation.lane
      from public.media_items m
     where m.id = any (v_media);
  end if;

  -- contains_women on media is a classification question only (fork 14): no case.
  if not (new.category = 'contains_women' and cardinality(v_media) > 0) then
    insert into moderation.conduct_cases (
      kind, lane, subject_user_id, post_id, comment_id, message_id,
      report_id, report_category, reporter_id, reporter_note
    ) values (
      'report',
      case when v_dangerous and new.target_type <> 'user' then 'urgent' else 'standard' end::moderation.lane,
      v_subject_user_id, v_post_id, v_comment_id, v_message_id,
      new.id, new.category, new.reporter_id, new.free_text_explanation
    );
  end if;

  return new;
end;
$$;

-- --- scheduled purges ----------------------------------------------------------------------------
-- Removed media past the hold, not under an active legal hold on the item, its
-- parent content or its uploader. The hold counts from the latest decision on
-- the item, else from classified_at; with neither the row is kept. Deleting the
-- row queues the object for the worker (media_items_queue_orphans).
create function moderation.purge_removed_media()
  returns integer language plpgsql set search_path = '' as $$
declare
  v_days integer := (select c.removed_media_hold_days from moderation.moderation_config c);
  v_deleted integer;
begin
  delete from public.media_items m
   where m.classification = 'removed'
     and coalesce(
           (select max(d.created_at) from moderation.media_decisions d where d.media_item_id = m.id),
           m.classified_at
         ) < now() - make_interval(days => v_days)
     and not exists (
       select 1 from moderation.legal_holds h
        where h.released_at is null
          and (h.media_item_id = m.id or h.post_id = m.post_id or h.comment_id = m.comment_id
               or h.message_id = m.message_id or h.user_id = m.uploader_id)
     );
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

create function moderation.purge_audit_log()
  returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_days integer := (select c.audit_retention_days from moderation.moderation_config c);
  v_deleted integer;
begin
  perform set_config('moderation.purging', 'on', true);
  delete from moderation.audit_log where at < now() - make_interval(days => v_days);
  get diagnostics v_deleted = row_count;
  perform set_config('moderation.purging', 'off', true);
  perform moderation.audit(null, 'system', 'audit_log.purge', 'audit_log', null,
                           jsonb_build_object('deleted', v_deleted, 'retention_days', v_days), null);
  return v_deleted;
end;
$$;

-- --- locks --------------------------------------------------------------------------------------------
alter table moderation.moderation_config enable row level security;
alter table moderation.sla_pauses enable row level security;
alter table moderation.rules enable row level security;
alter table moderation.review_skips enable row level security;
alter table moderation.media_decisions enable row level security;
alter table moderation.conduct_cases enable row level security;
alter table moderation.legal_holds enable row level security;
alter table moderation.authority_reports enable row level security;
alter table moderation.audit_log enable row level security;

revoke all on
  moderation.moderation_config, moderation.sla_pauses, moderation.rules,
  moderation.review_skips, moderation.media_decisions, moderation.conduct_cases,
  moderation.legal_holds, moderation.authority_reports, moderation.audit_log
  from public, anon, authenticated;
grant select, insert, update, delete on
  moderation.moderation_config, moderation.sla_pauses, moderation.review_skips,
  moderation.media_decisions, moderation.conduct_cases, moderation.legal_holds,
  moderation.authority_reports
  to service_role;
-- Rules are seeded copy; the audit log is written only through audit().
grant select on moderation.rules, moderation.audit_log to service_role;

revoke all on function
  moderation.get_moderation_config(),
  moderation.sla_minutes_for(moderation.lane),
  moderation.sla_due(timestamptz, integer),
  moderation.fill_lane_and_sla(),
  moderation.audit_log_append_only(),
  moderation.audit(uuid, text, text, text, text, jsonb, text),
  moderation.enqueue_report_for_review(),
  moderation.purge_removed_media(),
  moderation.purge_audit_log()
  from public, anon, authenticated;
grant execute on function
  moderation.get_moderation_config(),
  moderation.sla_minutes_for(moderation.lane),
  moderation.sla_due(timestamptz, integer),
  moderation.audit(uuid, text, text, text, text, jsonb, text),
  moderation.purge_removed_media(),
  moderation.purge_audit_log()
  to service_role;

-- Daily removed-media purge, monthly audit purge. Guarded as in
-- 20261020130100_draft_cleanup.sql: a missing extension, or a role that may
-- not create it, must not fail the migration.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('purge-removed-media', '41 2 * * *', 'select moderation.purge_removed_media()');
    perform cron.schedule('purge-audit-log', '23 3 1 * *', 'select moderation.purge_audit_log()');
  end if;
exception when others then
  raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end;
$$;
