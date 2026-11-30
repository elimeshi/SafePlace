-- ============================================================================
-- Phase 8a — visibility audit fixes (Task 16 audit, 2026-11-28)
--
-- 1. Byte swap (invariant #8). The owner of an object could delete the bytes
--    behind a classified media row and upload different bytes under the same
--    name: the row kept its verdict, so unreviewed bytes were served under it.
--    A client may no longer delete or overwrite an object any media row names
--    (detached rows included), and may upload only under its own folder
--    (`<uid>/…`, the shape api-client's uploadMedia writes). The service role
--    (the orphan sweep) is not bound by these policies; an orphan is queued
--    only once no row names it.
-- 2. The avatar opt-out (filterAppliesToAvatars = false lifts the sex group,
--    canViewProfilePhoto) was honoured by profiles_visible but not by
--    media_items_visible, so the storage SELECT policy refused the bytes of an
--    avatar the profile said to show.
-- Every new function revokes PUBLIC explicitly (see 20261122100360).
-- ============================================================================

-- --- 1 -------------------------------------------------------------------------
create function visibility.media_object_referenced(path text)
  returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.media_items m where m.storage_path = path or m.blurred_storage_path = path
  );
$$;

create policy media_objects_referenced_delete on storage.objects as restrictive for delete to authenticated
  using (not visibility.media_object_referenced(name));
-- No permissive UPDATE policy exists, so updates are already refused; this
-- keeps an upsert or move off a referenced name if one is ever added.
create policy media_objects_referenced_update on storage.objects as restrictive for update to authenticated
  using (not visibility.media_object_referenced(name))
  with check (not visibility.media_object_referenced(name));

-- 20260711000006_storage.sql, plus the uploader's own folder.
drop policy media_objects_insert on storage.objects;
create policy media_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and owner = auth.uid() and name like auth.uid()::text || '/%');

-- --- 2 -------------------------------------------------------------------------
-- 20261030100100_content_levels.sql body; the sex lift now also covers an
-- avatar for a viewer who opted out of avatar filtering.
create or replace view media_items_visible with (security_invoker = on) as
select
  m.id,
  m.post_id,
  m.comment_id,
  m.message_id,
  m.profile_id,
  m.uploader_id,
  m.classification,
  m.classified_at,
  m.created_at,
  case
    when perm.url_ok then m.storage_path
    when redact.ok then m.blurred_storage_path
    else null
  end as storage_path,
  not perm.url_ok as is_filtered,
  redact.ok as is_redacted,
  case when m.uploader_id = auth.uid() then m.sex_level        end as sex_level,
  case when m.uploader_id = auth.uid() then m.violence_level   end as violence_level,
  case when m.uploader_id = auth.uid() then m.religion_level   end as religion_level,
  case when m.uploader_id = auth.uid() then m.addictions_level end as addictions_level
from public.media_items m
cross join lateral (
  select visibility.media_url_permitted(
    m,
    visibility.media_in_viewers_family_space(m)
      or (m.profile_id is not null and not visibility.viewer_filters_avatars()),
    m.uploader_id = auth.uid()
  ) as url_ok
) perm
cross join lateral (
  select
    not perm.url_ok
    and m.classification = 'contains_women'
    and m.blurred_storage_path is not null
    and visibility.region_blur_enabled()
    and visibility.levels_visible(m, true) as ok
) redact;

grant select on media_items_visible to authenticated;

revoke all on function visibility.media_object_referenced(text) from public, anon;
grant execute on function visibility.media_object_referenced(text) to authenticated, service_role;
