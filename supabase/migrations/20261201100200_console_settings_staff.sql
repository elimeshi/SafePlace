-- ============================================================================
-- Phase 8b — console settings and staff management
--
-- Spec: docs/plans/phase-8-admin-portal.md §2 forks 5/9/24, §3.2, §4.2 (8b
-- block and "Staff invite"), §4.3, §10 q7; ADRs 0020, 0021.
--
-- Settings (fork 24): admins read, senior admins edit. A setting is a column
-- of moderation.pipeline_config or moderation.moderation_config (one row
-- each) named in moderation.config_editable_keys(); any other column, region
-- blur included (fork 24, ADR 0012), is locked until added there. The column
-- type and the check constraints below are the validation, so a direct
-- service-role write is held to the same limits: retention and removed-media
-- hold floors (legal #31, fork 22: raise, never lower), upper bounds on locks
-- and SLA windows, a well-formed ladder, model ids of a fixed shape. config_set
-- adds the JSON-type check, a required reason, and an audit row old → new.
-- Changes apply to new work only: sla_due_at is set once at creation (§3.6).
--
-- SLA pauses (§10 q7): senior admins add and remove Shabbat / Yom Tov windows
-- on the SLA tab. Not in the locked lab; the console marks it so.
--
-- Staff (fork 5, §3.2, §4.1): admins read the list (emails masked as the lab
-- shows them); senior admins change a role, deactivate and reactivate, each
-- with a reason. Nobody changes or deactivates themself, and the last active
-- senior admin can never be removed: the senior rows are locked first, so two
-- seniors demoting each other at once serialize and the second one fails.
-- Deactivation is instant (staff.current_role() requires active) and frees
-- the member's claims and case takes.
--
-- Invite: the pipeline's POST /staff/invite verifies the caller (console.me()
-- with the caller's JWT), creates the auth user with the service role, and
-- writes the member through moderation.staff_invite_member, which re-checks
-- the inviter, decides the link (invite, recovery for unfinished onboarding,
-- none), records invited_by and audits the invite with the link kind. An
-- existing senior admin is never re-linked from the console: a recovery link
-- to a senior account would hand it to whoever holds the inviting session.
-- ============================================================================

-- Every console change carries a written reason (audit_log.reason).
create function moderation.require_reason(p_reason text)
  returns void language plpgsql immutable set search_path = '' as $$
begin
  if nullif(btrim(p_reason), '') is null or length(p_reason) > 1000 then
    raise exception 'a change needs a reason' using errcode = '22023';
  end if;
end;
$$;

-- --- settings ------------------------------------------------------------------------
-- The editable settings. Every other column of the two config tables is locked.
create function moderation.config_editable_keys()
  returns text[] language sql immutable set search_path = '' as $$
  select array[
    -- pipeline_config
    'low_max', 'high_min', 'model_id', 'escalation_model_id', 'batch_size',
    -- moderation_config
    'ai_answer_mode', 'claim_minutes', 'case_lock_minutes',
    'sla_urgent_minutes', 'sla_images_minutes', 'sla_standard_minutes', 'sla_appeals_minutes',
    'sla_at_risk_ratio', 'strike_days', 'ladder', 'removed_media_hold_days', 'audit_retention_days',
    'price_per_1k',
    -- abuse patterns (migration 20261201100000)
    'abuse_window_days', 'abuse_reports_filed_min', 'abuse_decided_min', 'abuse_dismissed_ratio_min',
    'abuse_message_requests_min'
  ];
$$;

-- A model id as the providers spell them ("claude-haiku-5-5"); nothing else
-- (no "copy:" pseudo-ids, no free text).
create function moderation.model_id_valid(p text)
  returns boolean language sql immutable set search_path = '' as $$
  select p ~ '^[a-z0-9][a-z0-9.\-]{0,63}$';
$$;

-- 1 to 6 known steps, one dimension, no nulls, never stepping down.
create function moderation.ladder_valid(p text[])
  returns boolean language sql immutable set search_path = '' as $$
  select array_ndims(p) = 1
     and cardinality(p) between 1 and 6
     and array_position(p, null) is null
     and p <@ array['warning', 'suspension_24h', 'suspension_7d', 'permanent_ban']
     -- array order is the rank (moderation.penalty_rank), inlined: a check constraint
     -- runs with the writer's rights, and penalty_rank is not granted to service_role.
     and not exists (select 1 from generate_subscripts(p, 1) i
                      where i > 1
                        and array_position(array['warning', 'suspension_24h', 'suspension_7d', 'permanent_ban'], p[i])
                          < array_position(array['warning', 'suspension_24h', 'suspension_7d', 'permanent_ban'], p[i - 1]));
$$;

-- model id → non-negative number.
create function moderation.price_list_valid(p jsonb)
  returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object'
     and not exists (select 1 from jsonb_each(p) e
                      where not moderation.model_id_valid(e.key)
                         or case when jsonb_typeof(e.value) = 'number' then (e.value)::numeric < 0 else true end);
$$;

-- The seeded values satisfy all of these (defaults; nothing edited them before 8b).
alter table moderation.moderation_config
  add constraint config_retention_floors
    check (audit_retention_days >= 730 and removed_media_hold_days >= 90),
  add constraint config_lock_bounds
    check (claim_minutes <= 240 and case_lock_minutes <= 240),
  add constraint config_sla_bounds
    check (sla_urgent_minutes <= 10080 and sla_images_minutes <= 10080
           and sla_standard_minutes <= 10080 and sla_appeals_minutes <= 10080),
  add constraint config_ladder_valid check (moderation.ladder_valid(ladder)),
  add constraint config_price_list_valid check (moderation.price_list_valid(price_per_1k));
alter table moderation.pipeline_config
  add constraint config_model_ids_valid
    check (moderation.model_id_valid(model_id)
           and (escalation_model_id is null or moderation.model_id_valid(escalation_model_id)));

-- Every setting value, the locked keys, whether the caller may edit, and the
-- latest change per key (lab aSettings "שונה היום ע״י אלי מ.").
-- shortcut: the latest change is found by scanning settings.update rows; add
-- an index on audit_log (action, target_id) if the log grows past ~1M rows.
create function console.config_get()
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_role staff.staff_role;
begin
  perform staff.require('admin');
  v_role := staff.current_role();
  perform moderation.audit(auth.uid(), v_role::text, 'config.get', null, null, null, null);
  return jsonb_build_object(
    'values', (to_jsonb(moderation.get_pipeline_config()) || to_jsonb(moderation.get_moderation_config()))
              - 'id' - 'updated_at',
    'editable', to_jsonb(moderation.config_editable_keys()),
    'can_edit', v_role = 'senior_admin',
    'changes', coalesce((
      select jsonb_object_agg(k.target_id, jsonb_build_object('at', k.at, 'by_name', k.by_name))
        from (select distinct on (l.target_id) l.target_id, l.at, moderation.staff_name(l.actor_id) as by_name
                from moderation.audit_log l
               where l.action = 'settings.update'
               order by l.target_id, l.id desc) k
    ), '{}'::jsonb)
  );
end;
$$;

-- One key per call. Returns {key, old, new} as stored (numeric scale applied).
create function console.config_set(p_key text, p_value jsonb, p_reason text)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_table text;
  v_type text;
  v_nullable boolean;
  v_json text;
  v_want text;
  v_old jsonb;
  v_new jsonb;
begin
  perform staff.require('senior_admin');
  perform moderation.require_reason(p_reason);

  select c.table_name::text, c.data_type::text, c.is_nullable = 'YES'
    into v_table, v_type, v_nullable
    from information_schema.columns c
   where c.table_schema = 'moderation'
     and c.table_name in ('pipeline_config', 'moderation_config')
     and c.column_name = p_key
     and c.column_name not in ('id', 'updated_at');
  if v_table is null then
    raise exception 'unknown setting %', p_key using errcode = '22023';
  end if;
  if not p_key = any (moderation.config_editable_keys()) then
    raise exception 'setting % is locked', p_key using errcode = '22023';
  end if;

  -- The JSON type must match the column: jsonb_populate_record would turn 5 into '5'.
  v_json := coalesce(jsonb_typeof(p_value), 'null');
  v_want := case v_type
              when 'integer' then 'number'
              when 'numeric' then 'number'
              when 'text' then 'string'
              when 'boolean' then 'boolean'
              when 'ARRAY' then 'array'
              else v_json
            end;
  if v_json = 'null' then
    if not v_nullable then
      raise exception 'invalid value for %', p_key using errcode = '22023';
    end if;
  elsif v_json <> v_want or (v_type = 'text' and btrim(p_value #>> '{}') = '') then
    raise exception 'invalid value for %', p_key using errcode = '22023';
  end if;

  -- The row lock makes old → new exact when two seniors save at once.
  execute format('select to_jsonb(c) -> %L from moderation.%I c for update', p_key, v_table) into v_old;
  begin
    execute format(
      'update moderation.%I set %I = (jsonb_populate_record(null::moderation.%I, $1)).%I, updated_at = now()',
      v_table, p_key, v_table, p_key
    ) using jsonb_build_object(p_key, p_value);
  exception
    when invalid_text_representation or numeric_value_out_of_range or check_violation
      or not_null_violation or invalid_parameter_value or datetime_field_overflow then
      raise exception 'invalid value for %', p_key using errcode = '22023';
  end;
  execute format('select to_jsonb(c) -> %L from moderation.%I c', p_key, v_table) into v_new;
  if v_new = v_old then
    raise exception 'setting % is unchanged', p_key using errcode = '22023';
  end if;

  perform moderation.audit(auth.uid(), 'senior_admin', 'settings.update', 'setting', p_key,
                           jsonb_build_object('key', v_table || '.' || p_key, 'old', v_old, 'new', v_new),
                           btrim(p_reason));
  return jsonb_build_object('key', p_key, 'old', v_old, 'new', v_new);
end;
$$;

-- --- SLA pauses (§10 q7) -------------------------------------------------------------
-- Current and upcoming windows; past ones no longer move a deadline.
create function console.sla_pause_list()
  returns table (id uuid, starts_at timestamptz, ends_at timestamptz, label text)
  language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform staff.require('admin');
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'sla_pause.list', null, null, null, null);
  return query
  select p.id, p.starts_at, p.ends_at, p.label from moderation.sla_pauses p
   where p.ends_at > now()
   order by p.starts_at, p.ends_at;
end;
$$;

create function console.sla_pause_add(p_starts_at timestamptz, p_ends_at timestamptz, p_label text, p_reason text)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform staff.require('senior_admin');
  perform moderation.require_reason(p_reason);
  -- The longest real window (Rosh Hashana into Shabbat) is about 3 days.
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at or p_ends_at <= now()
     or p_ends_at - p_starts_at > interval '4 days' or length(p_label) > 100 then
    raise exception 'invalid pause window' using errcode = '22023';
  end if;
  insert into moderation.sla_pauses (starts_at, ends_at, label)
  values (p_starts_at, p_ends_at, nullif(btrim(p_label), ''))
  returning id into v_id;
  perform moderation.audit(auth.uid(), 'senior_admin', 'settings.sla_pause_add', 'sla_pause', v_id::text,
                           jsonb_build_object('starts_at', p_starts_at, 'ends_at', p_ends_at, 'label', p_label),
                           btrim(p_reason));
  return v_id;
end;
$$;

create function console.sla_pause_remove(p_id uuid, p_reason text)
  returns void language plpgsql security definer set search_path = '' as $$
declare
  p moderation.sla_pauses;
begin
  perform staff.require('senior_admin');
  perform moderation.require_reason(p_reason);
  delete from moderation.sla_pauses s where s.id = p_id returning * into p;
  if p.id is null then
    raise exception 'no such pause' using errcode = 'P0002';
  end if;
  perform moderation.audit(auth.uid(), 'senior_admin', 'settings.sla_pause_remove', 'sla_pause', p_id::text,
                           jsonb_build_object('starts_at', p.starts_at, 'ends_at', p.ends_at, 'label', p.label),
                           btrim(p_reason));
end;
$$;

-- --- staff management (fork 5) ---------------------------------------------------------
-- Staff data only: name, sign-in email, role, state, 2FA, last sign-in. No app
-- data. Admins read it with the email masked as the lab shows it ("eli@…");
-- senior admins get the full address.
create function console.staff_list()
  returns table (user_id uuid, display_name text, email text, role staff.staff_role, active boolean,
                 mfa boolean, last_sign_in_at timestamptz, created_at timestamptz,
                 deactivated_at timestamptz, is_me boolean)
  language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_senior boolean;
begin
  perform staff.require('admin');
  v_senior := staff.current_role() = 'senior_admin';
  perform moderation.audit(auth.uid(), staff.current_role()::text, 'staff.list', null, null, null, null);
  return query
  select m.user_id, m.display_name,
         case when v_senior then u.email::text else split_part(u.email::text, '@', 1) || '@…' end,
         m.role, m.active,
         exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified'),
         u.last_sign_in_at, m.created_at, m.deactivated_at, m.user_id = auth.uid()
    from staff.members m
    join auth.users u on u.id = m.user_id
   order by m.active desc, m.role desc, m.display_name;
end;
$$;

-- Raises when removing p_target would leave no active senior admin. Locks the
-- active senior rows first: in READ COMMITTED the caller then sees any
-- demotion that committed while it waited (callers re-check their own role
-- after this).
create function staff.assert_senior_remains(p_target uuid)
  returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from staff.members m where m.role = 'senior_admin' and m.active for update;
  if exists (select 1 from staff.members m where m.user_id = p_target and m.role = 'senior_admin' and m.active)
     and not exists (select 1 from staff.members m
                      where m.role = 'senior_admin' and m.active and m.user_id <> p_target) then
    raise exception 'the last active senior admin cannot be removed' using errcode = '55000';
  end if;
end;
$$;

-- The member to change, locked; refuses yourself, an unknown member and a deactivated one.
create function staff.lock_other_member(p_user_id uuid)
  returns staff.members language plpgsql security definer set search_path = '' as $$
declare
  v staff.members;
begin
  if p_user_id = auth.uid() then
    raise exception 'you cannot change your own staff account' using errcode = '42501';
  end if;
  perform staff.assert_senior_remains(p_user_id);
  perform staff.require('senior_admin');
  select * into v from staff.members m where m.user_id = p_user_id for update;
  if v.user_id is null then
    raise exception 'no such staff member' using errcode = 'P0002';
  end if;
  if not v.active then
    raise exception 'the staff member is already deactivated' using errcode = '55000';
  end if;
  return v;
end;
$$;

create function console.staff_set_role(p_user_id uuid, p_role staff.staff_role, p_reason text)
  returns void language plpgsql security definer set search_path = '' as $$
declare
  v staff.members;
begin
  perform staff.require('senior_admin');
  perform moderation.require_reason(p_reason);
  v := staff.lock_other_member(p_user_id);
  if v.role = p_role then
    raise exception 'the role is unchanged' using errcode = '22023';
  end if;
  update staff.members m set role = p_role where m.user_id = p_user_id;
  -- A demotion frees the member's case takes, as deactivation does.
  if p_role < v.role then
    update moderation.conduct_cases x
       set taken_by = null, taken_until = null, status = 'pending'
     where x.taken_by = p_user_id and x.status <> 'resolved';
  end if;
  perform moderation.audit(auth.uid(), 'senior_admin', 'staff.role', 'staff', p_user_id::text,
                           jsonb_build_object('old', v.role, 'new', p_role), btrim(p_reason));
end;
$$;

-- Instant: every console RPC re-checks active. Open claims and case takes are
-- freed so the work returns to the queue now, not when the lock lapses.
create function console.staff_deactivate(p_user_id uuid, p_reason text)
  returns void language plpgsql security definer set search_path = '' as $$
declare
  v staff.members;
begin
  perform staff.require('senior_admin');
  perform moderation.require_reason(p_reason);
  v := staff.lock_other_member(p_user_id);
  update staff.members m set active = false, deactivated_at = now() where m.user_id = p_user_id;
  delete from staff.review_entries e where e.user_id = p_user_id;
  update moderation.review_queue t
     set claimed_by = null, claimed_until = null, status = 'pending'
   where t.claimed_by = p_user_id and t.status <> 'resolved';
  update moderation.conduct_cases x
     set taken_by = null, taken_until = null, status = 'pending'
   where x.taken_by = p_user_id and x.status <> 'resolved';
  perform moderation.audit(auth.uid(), 'senior_admin', 'staff.deactivate', 'staff', p_user_id::text,
                           jsonb_build_object('role', v.role), btrim(p_reason));
end;
$$;

-- Back to the role they had; 2FA and password are kept, so they sign in as before.
create function console.staff_reactivate(p_user_id uuid, p_reason text)
  returns void language plpgsql security definer set search_path = '' as $$
declare
  v staff.members;
begin
  perform staff.require('senior_admin');
  perform moderation.require_reason(p_reason);
  select * into v from staff.members m where m.user_id = p_user_id for update;
  if v.user_id is null then
    raise exception 'no such staff member' using errcode = 'P0002';
  end if;
  if v.active then
    raise exception 'the staff member is already active' using errcode = '55000';
  end if;
  update staff.members m set active = true, deactivated_at = null where m.user_id = p_user_id;
  perform moderation.audit(auth.uid(), 'senior_admin', 'staff.reactivate', 'staff', p_user_id::text,
                           jsonb_build_object('role', v.role), btrim(p_reason));
end;
$$;

-- --- invite (service role; called by POST /staff/invite) -------------------------------
-- The handler verified the caller's JWT (senior admin at aal2); this re-checks
-- the inviter is still an active senior admin, writes the member through
-- staff_upsert_member (staff auth accounts only; an existing member is kept as
-- is) and decides the link from the auth state the handler read:
--   none     deactivated, or onboarding finished (a verified 2FA factor);
--   recovery confirmed email but no verified factor (onboarding unfinished);
--   invite   otherwise.
-- An existing senior admin is refused: no console link for a senior account.
-- Records invited_by on a new member and audits every invite with its link.
create function moderation.staff_invite_member(
  p_inviter uuid, p_user_id uuid, p_role staff.staff_role, p_display_name text,
  p_confirmed boolean, p_onboarded boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_existing boolean;
  v staff.members;
  v_link text;
begin
  if not exists (select 1 from staff.members m
                  where m.user_id = p_inviter and m.active and m.role = 'senior_admin') then
    raise exception 'staff access denied' using errcode = '42501';
  end if;
  if nullif(btrim(p_display_name), '') is null or length(p_display_name) > 80 then
    raise exception 'invalid display name' using errcode = '22023';
  end if;
  v_existing := exists (select 1 from staff.members m where m.user_id = p_user_id);
  if v_existing and (select m.role from staff.members m where m.user_id = p_user_id) = 'senior_admin' then
    raise exception 'an existing senior admin account cannot be re-linked from the console'
      using errcode = '55000';
  end if;
  perform moderation.staff_upsert_member(p_user_id, p_role, btrim(p_display_name));
  if not v_existing then
    update staff.members m set invited_by = p_inviter where m.user_id = p_user_id;
  end if;
  select * into v from staff.members m where m.user_id = p_user_id;
  v_link := case
              when not v.active or p_onboarded then 'none'
              when p_confirmed then 'recovery'
              else 'invite'
            end;
  perform moderation.audit(p_inviter, 'senior_admin', 'staff.invite', 'staff', p_user_id::text,
                           jsonb_build_object('role', v.role, 'existing', v_existing, 'link', v_link), null);
  return jsonb_build_object('role', v.role, 'active', v.active, 'existing', v_existing, 'link', v_link);
end;
$$;

-- --- grants -----------------------------------------------------------------------------
revoke all on function
  moderation.require_reason(text),
  moderation.config_editable_keys(),
  moderation.model_id_valid(text),
  moderation.ladder_valid(text[]),
  moderation.price_list_valid(jsonb),
  moderation.staff_invite_member(uuid, uuid, staff.staff_role, text, boolean, boolean),
  staff.assert_senior_remains(uuid),
  staff.lock_other_member(uuid)
  from public, anon, authenticated;
grant execute on function moderation.staff_invite_member(uuid, uuid, staff.staff_role, text, boolean, boolean)
  to service_role;
-- The validators back check constraints, which run with the writer's rights.
grant execute on function
  moderation.model_id_valid(text), moderation.ladder_valid(text[]), moderation.price_list_valid(jsonb)
  to service_role;

revoke all on function
  console.config_get(),
  console.config_set(text, jsonb, text),
  console.sla_pause_list(),
  console.sla_pause_add(timestamptz, timestamptz, text, text),
  console.sla_pause_remove(uuid, text),
  console.staff_list(),
  console.staff_set_role(uuid, staff.staff_role, text),
  console.staff_deactivate(uuid, text),
  console.staff_reactivate(uuid, text)
  from public, anon;
grant execute on function
  console.config_get(),
  console.config_set(text, jsonb, text),
  console.sla_pause_list(),
  console.sla_pause_add(timestamptz, timestamptz, text, text),
  console.sla_pause_remove(uuid, text),
  console.staff_list(),
  console.staff_set_role(uuid, staff.staff_role, text),
  console.staff_deactivate(uuid, text),
  console.staff_reactivate(uuid, text)
  to authenticated;
