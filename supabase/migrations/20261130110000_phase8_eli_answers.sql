-- ============================================================================
-- Phase 8a — Eli's answers to the 8a open questions (2026-11-30)
--
-- Earlier migrations are applied on hosted, so each changed function is
-- restated whole here (create or replace, same signature).
--
-- 1. Every permanent ban needs the subject's display name typed exactly
--    (confirm_name), whether the ladder reached it or a direct rule
--    (physical_threat, minors_risk, severe_harassment) imposed it. Before,
--    only a ladder-reached ban did.
-- 2. Admins never read the text of a message its sender unsent
--    (deleted_for_everyone): case_message_context returns text null and
--    keeps the flag; case_content (case_get, the cases_list excerpt) returns
--    text null.
-- 3. review_get says where a reported comment's post lives: commentOn is
--    public, followers, group or family (review_context's order; never a
--    group or Family Space name), null for anything but a comment.
-- ============================================================================

-- --- 2: case_content ---------------------------------------------------------
-- The content a case is about: live, else the snapshot taken at creation.
create or replace function moderation.case_content(c moderation.conduct_cases)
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
    (select jsonb_build_object('kind', 'message', 'id', m.id,
                               'text', case when m.deleted_for_everyone then null else m.text end,
                               'created_at', m.created_at,
                               'removed', m.removed_at is not null, 'deleted', false,
                               'deleted_by_owner', m.deleted_by_owner_at is not null)
       from public.messages m where m.id = c.message_id),
    (c.content_snapshot - 'author_id')
      || jsonb_build_object('id', null, 'removed', false, 'deleted', true, 'deleted_by_owner', false)
  );
$$;

-- --- 2: case_message_context -------------------------------------------------
-- Fork 25: the reported message and the `p_before_count` before it. Counts
-- are 5, 15, 25 … 105; each step past 5 needs a reason (its own audit row),
-- and a call may go at most 10 past the most this admin already opened on
-- this case. Text only, media as chips, the other party anonymized: no
-- message id (an id would identify them through user_search). A deleted
-- message falls back to the case snapshot alone.
create or replace function console.case_message_context(p_case_id uuid, p_before_count integer default 5, p_reason text default null)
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
             'created_at', t.created_at, 'text', case when t.deleted_for_everyone then null else t.text end,
             'reported', t.id = m.id, 'deleted', false,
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

-- --- 1: case_decide -----------------------------------------------------------
-- p_decision: {type, rule_key?, penalty?, reason?, confirm_name?, remove_content?,
-- counts_as_strike?, authority?: {agency, reported_on, reference, note?},
-- also_resolve?: uuid[], media_ids?: uuid[], urgent?: bool}. See §3.4 and the
-- signature list in the Task 8 report.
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

-- --- 3: review_get ------------------------------------------------------------
create or replace function console.review_get(p_task_id uuid)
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
    -- (3) A comment's post, labelled as review_context labels a post.
    'commentOn', (select case
                           when p.source_kind = 'group' then 'group'
                           when p.source_kind = 'family_space' then 'family'
                           when a.kind = 'family_space' then 'family'
                           when a.kind = 'group' then 'group'
                           when a.kind = 'followers_only' then 'followers'
                           else 'public'
                         end
                    from public.media_items m
                    join public.comments x on x.id = m.comment_id
                    join public.posts p on p.id = x.post_id
                    left join lateral (
                      select pa.kind from public.post_audiences pa
                       where pa.post_id = p.id order by pa.position limit 1
                    ) a on true
                   where m.id = q.media_item_id and ctx.context_kind = 'comment'),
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

-- --- grants (restated) ----------------------------------------------------------
revoke all on function moderation.case_content(moderation.conduct_cases) from public, anon, authenticated;
revoke all on function
  console.case_message_context(uuid, integer, text),
  console.case_decide(uuid, jsonb),
  console.review_get(uuid)
  from public, anon;
grant execute on function
  console.case_message_context(uuid, integer, text),
  console.case_decide(uuid, jsonb),
  console.review_get(uuid)
  to authenticated;
