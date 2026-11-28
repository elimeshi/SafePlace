-- ============================================================================
-- Phase 8a — service-role staff member upsert
--
-- Spec: docs/plans/phase-8-admin-portal.md §4.2 ("Staff invite").
--
-- The staff schema stays out of PostgREST's exposed schemas (exposing it would
-- also expose staff.current_role()/require() to every authenticated caller), so
-- service-role callers write staff.members through this one function in the
-- already-exposed moderation schema. Callers: the bootstrap-staff script (8a)
-- and the POST /staff/invite handler (8b).
--
-- Only dedicated staff accounts qualify: the auth user must carry
-- app_metadata.staff = true and must have no app profile. An existing member is
-- left untouched (role, display name and active stay as they are; reactivation
-- and role changes go through the console) and its current role is returned.
-- ============================================================================

create function moderation.staff_upsert_member(
  p_user_id uuid, p_role staff.staff_role, p_display_name text
) returns staff.staff_role
  language plpgsql security definer set search_path = '' as $$
declare
  v_role staff.staff_role;
begin
  if (select u.raw_app_meta_data ->> 'staff' from auth.users u where u.id = p_user_id)
       is distinct from 'true' then
    raise exception 'not a staff auth account' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'an app account cannot be staff' using errcode = '22023';
  end if;

  insert into staff.members (user_id, display_name, role)
  values (p_user_id, p_display_name, p_role)
  on conflict (user_id) do nothing;

  select m.role into v_role from staff.members m where m.user_id = p_user_id;
  return v_role;
end;
$$;

revoke all on function moderation.staff_upsert_member(uuid, staff.staff_role, text)
  from public, anon, authenticated;
grant execute on function moderation.staff_upsert_member(uuid, staff.staff_role, text)
  to service_role;
