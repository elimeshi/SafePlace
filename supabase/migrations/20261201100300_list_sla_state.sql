-- ============================================================================
-- Phase 8b — the server's SLA state in the review queue
--
-- console.review_list gains `sla_state` ('ok' | 'risk' | 'late'), from
-- moderation.sla_state (migration 20261201100100): stored SLA pauses and
-- moderation_config.sla_at_risk_ratio, as dash_ops counts them. The queue
-- screen computed a state without pauses at a fixed 0.75, so the dashboard
-- and the queue could disagree. console.cases_list gains the same column in
-- 20261201100000.
--
-- review_list is on hosted (20261122100400) and its return type changes, so it
-- is dropped and created again; the body is unchanged except for the column.
-- ============================================================================

drop function console.review_list(moderation.lane, boolean);

-- --- list (no text, no media) ----------------------------------------------------------
-- One row per parent content. `id` is its lowest-position open task (the one
-- to claim); the rest describes the whole group, so an urgent task on image 3
-- is not hidden behind image 1: lane, reason and report_category come from the
-- most urgent task, sla_due_at is the earliest deadline, is_appeal / stuck /
-- claimed / claimed_by_me hold when any task does. media_open counts the
-- group's open tasks. Per caller, tasks they skipped and tasks two pairs of
-- eyes keeps from them are left out before grouping (they could not claim
-- either). Urgent first, then by deadline. sla_state is the group's: its
-- earliest created_at against its earliest deadline (what the row shows).
create function console.review_list(p_lane moderation.lane default null, p_include_stuck boolean default true)
  returns table (
    id uuid, lane moderation.lane, reason moderation.review_reason, created_at timestamptz,
    sla_due_at timestamptz, context_kind text, media_count integer, media_open integer, report_category text,
    is_appeal boolean, stuck boolean, skip_count integer,
    claimed boolean, claimed_by_me boolean, claimed_until timestamptz, sla_state text
  )
  language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_count integer;
  v_ratio numeric := (select k.sla_at_risk_ratio from moderation.moderation_config k);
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
         max(v.t_until) filter (where v.t_by = auth.uid() and v.t_until > now()),
         moderation.sla_state(min(v.t_created), min(v.t_sla), now(), v_ratio)
    from v
   group by v.t_parent
  ) g
   order by g.g_lane = 'urgent' desc, g.g_sla, g.g_id;

  get diagnostics v_count = row_count;
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'review.list', null, null,
                           jsonb_build_object('lane', p_lane, 'include_stuck', p_include_stuck, 'rows', v_count), null);
end;
$$;

revoke all on function console.review_list(moderation.lane, boolean) from public, anon;
grant execute on function console.review_list(moderation.lane, boolean) to authenticated;
