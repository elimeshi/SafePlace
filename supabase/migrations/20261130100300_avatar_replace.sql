-- ============================================================================
-- Phase 5a — migration D: replacing an avatar deletes the previous one
--
-- Spec: docs/plans/phase-5a-personal-area.md §4.4. (Its first bullet, the
-- avatar opt-out in media_items_visible, was fixed by Phase 8a in
-- 20261122100600_visibility_audit_fixes.sql.)
--
-- When avatar_media_id or avatar_preset changes, the previous avatar's
-- media_items row is deleted, so the orphan queue
-- (moderation.queue_orphaned_objects) removes the object and its pipeline rows
-- (jobs, review tasks, scores) go with it by their ON DELETE CASCADE. It is
-- kept when moderation retains it: removed media (evidence, fork 22) or media
-- under a legal hold (moderation.media_held). guard_media_delete would refuse
-- that delete here (a nested client-role delete raises), so it is skipped,
-- never forced; the purge deletes it when its time comes. Only a profile
-- media row of this profile is ever touched (profiles_account_guard requires
-- the avatar to be one since 20261130100000).
-- ============================================================================

create function public.profiles_avatar_replaced()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.media_items m
   where m.id = old.avatar_media_id
     and m.id is distinct from new.avatar_media_id
     and m.profile_id = old.id
     and m.classification <> 'removed'
     and not moderation.media_held(m);
  return null;
end;
$$;

create trigger profiles_avatar_replaced
  after update of avatar_media_id, avatar_preset on public.profiles
  for each row
  when (old.avatar_media_id is not null
        and (old.avatar_media_id, old.avatar_preset) is distinct from (new.avatar_media_id, new.avatar_preset))
  execute function public.profiles_avatar_replaced();

revoke all on function public.profiles_avatar_replaced() from public, anon, authenticated;
