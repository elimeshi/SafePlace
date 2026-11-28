-- ============================================================================
-- Phase 8a — hardening follow-ups (independent review of Task 6b, 2026-11-28)
--
-- Spec: docs/plans/phase-8a-tasks.md Task 6b; lead decisions on the review.
--
-- 1. A hold is never disclosed to its subject, and a user's delete never
--    fails because of moderation retention (lead decision, flagged to Eli).
--    a. A client deleting removed or held media: the row is detached silently
--       (parents null, detached_at) instead of raising. Every other delete
--       outside purge_removed_media still raises.
--    b. A client deleting a post, comment or message that a legal hold covers
--       (on the content, its author, or anything its cascade would reach, such
--       as someone's held comment under the post): the row is kept and marked
--       deleted_by_owner_at, and is gone for everyone in the app, its author
--       included. The purge deletes it once no unreleased hold covers it.
--       Staff read it through SECURITY DEFINER console functions.
--    c. purge_abandoned_drafts deletes directly, so 1b keeps a held draft
--       instead of failing the batch.
--    A cascade that reaches held content from a flow not built yet raises
--    rather than leave a row pointing at a deleted parent: account deletion
--    (auth.users / profiles cascade by author_id, uploader_id, profile_id) and
--    group or Family Space deletion. Those flows must detach or soft-delete
--    held content themselves. In particular, deleting an auth.users row whose
--    media is removed or held raises (the 20261122100350 comment on avatars
--    understated this); account deletion must detach by uploader_id first.
-- 2. One classification appeal per (media item, appellant, appealed decision):
--    re-appealing the same decision returns the existing appeal, whatever its
--    status; a new reviewer decision may be appealed once.
-- 4. A suspended user may unsend a message (deleted_for_everyone); only text
--    and edited_at are 'message' writes (column check, like
--    profiles_account_guard).
-- 5. The counts answer only an app reader (not staff, not banned).
-- 6. Media whose parent post, comment or message was removed by an admin or
--    kept after its author deleted it is hidden from its uploader too.
-- 7. Pipeline functions in moderation kept the default PUBLIC execute. Every
--    moderation function is now closed to client roles. Every new staff,
--    console or moderation function must revoke PUBLIC explicitly.
-- ============================================================================

-- --- 1b: owner-deleted, kept under a hold ------------------------------------
alter table public.posts    add column deleted_by_owner_at timestamptz;
alter table public.comments add column deleted_by_owner_at timestamptz;
alter table public.messages add column deleted_by_owner_at timestamptz;

-- 20261122100200_account_enforcement.sql body, plus deleted_by_owner_at:
-- server-set only, like removed_at.
create or replace function public.removed_at_guard()
  returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.removed_at is not null or new.deleted_by_owner_at is not null then
        raise exception 'removed_at is not client-writable' using errcode = '42501';
      end if;
    elsif (new.removed_at, new.deleted_by_owner_at) is distinct from (old.removed_at, old.deleted_by_owner_at) then
      raise exception 'removed_at is not client-writable' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Whether an unreleased hold covers the content or anything deleting it would
-- cascade to. Author holds count: a held user's content is evidence too.
create function moderation.message_held(p_message uuid)
  returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from moderation.legal_holds h, public.messages x
     where x.id = p_message and h.released_at is null
       and (h.message_id = x.id or h.user_id = x.sender_id)
  );
$$;

create function moderation.comment_held(p_comment uuid)
  returns boolean language sql stable set search_path = '' as $$
  with recursive tree as (
    select c.id, c.author_id from public.comments c where c.id = p_comment
    union all
    select r.id, r.author_id from public.comments r join tree t on r.parent_comment_id = t.id
  )
  select exists (
    select 1 from moderation.legal_holds h, tree t
     where h.released_at is null and (h.comment_id = t.id or h.user_id = t.author_id)
  );
$$;

create function moderation.post_held(p_post uuid)
  returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from moderation.legal_holds h
     where h.released_at is null
       and (h.post_id = p_post
            or h.user_id = (select p.author_id from public.posts p where p.id = p_post)
            or exists (select 1 from public.comments c
                        where c.post_id = p_post and (h.comment_id = c.id or h.user_id = c.author_id)))
  );
$$;

-- Runs before detach_retained_media (trigger names sort "custody" < "detach"),
-- so a kept post keeps its media attached. Only a direct delete is kept: in a
-- cascade (pg_trigger_depth() > 1) the parent row is already going, so keeping
-- this one would leave it pointing at nothing; that raises instead (see 1).
create function moderation.keep_held_content()
  returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_held boolean;
begin
  if coalesce(current_setting('moderation.purge_removed_media', true), '') = 'on' then
    return old;  -- the purge deletes only what no hold covers
  end if;
  if tg_table_name = 'posts' then
    v_held := moderation.post_held(old.id);
  elsif tg_table_name = 'comments' then
    v_held := moderation.comment_held(old.id);
  else
    v_held := moderation.message_held(old.id);
  end if;
  if not v_held then
    return old;
  end if;
  if pg_trigger_depth() > 1 then
    raise exception 'content is retained by moderation' using errcode = '42501';
  end if;
  if tg_table_name = 'posts' then
    update public.posts set deleted_by_owner_at = coalesce(deleted_by_owner_at, now()) where id = old.id;
  elsif tg_table_name = 'comments' then
    -- The replies a delete would have cascaded to go with it.
    with recursive tree as (
      select old.id as id
      union all
      select r.id from public.comments r join tree t on r.parent_comment_id = t.id
    )
    update public.comments c set deleted_by_owner_at = coalesce(c.deleted_by_owner_at, now())
     where c.id in (select id from tree);
  else
    update public.messages set deleted_by_owner_at = coalesce(deleted_by_owner_at, now()) where id = old.id;
  end if;
  return null;
end;
$$;

create trigger posts_custody_keep_held before delete on public.posts
  for each row execute function moderation.keep_held_content();
create trigger comments_custody_keep_held before delete on public.comments
  for each row execute function moderation.keep_held_content();
create trigger messages_custody_keep_held before delete on public.messages
  for each row execute function moderation.keep_held_content();

-- --- 1a: a client's delete of retained media detaches it silently -----------------
-- 20261122100350_enforcement_hardening.sql body, with the client branch. An
-- avatar is unset too (the media FK would have nulled it on a real delete).
-- In a cascade the row cannot stay (its uploader or parent is going): raise.
create or replace function moderation.guard_media_delete()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not (old.classification = 'removed' or moderation.media_held(old)) then
    return old;
  end if;
  if auth.jwt() ->> 'role' in ('authenticated', 'anon') then
    if pg_trigger_depth() = 1 then
      update public.profiles set avatar_media_id = null where avatar_media_id = old.id;
      update public.media_items
         set post_id = null, comment_id = null, message_id = null, profile_id = null,
             detached_at = coalesce(detached_at, now())
       where id = old.id;
      return null;
    end if;
  elsif coalesce(current_setting('moderation.purge_removed_media', true), '') = 'on' then
    return old;
  end if;
  raise exception 'media is retained by moderation' using errcode = '42501';
end;
$$;

-- --- read paths: kept content is gone; 6: media of a gone parent -------------------
-- 20261122100350_enforcement_hardening.sql body plus deleted_by_owner_at.
create or replace function visibility.post_visible(p public.posts)
  returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    visibility.viewer_reads_app()
    and p.removed_at is null
    and p.deleted_by_owner_at is null
    and not visibility.is_banned(p.author_id)
    and case
      when p.status = 'draft' then p.author_id = auth.uid()
      else not visibility.is_blocked_with(p.author_id)
        and exists (
          select 1 from public.post_audiences a
          where a.post_id = p.id and visibility.audience_satisfied(a, p.author_id)
        )
    end,
    false
  );
$$;

-- 20261122100200_account_enforcement.sql body plus deleted_by_owner_at.
create or replace function visibility.comment_visible(c public.comments)
  returns boolean language sql stable security definer set search_path = '' as $$
  select c.removed_at is null
     and c.deleted_by_owner_at is null
     and not visibility.is_banned(c.author_id)
     and not visibility.is_blocked_with(c.author_id)
     and not visibility.viewer_muted(c.author_id)
     and exists (
       select 1 from public.posts p where p.id = c.post_id and visibility.post_visible(p)
     );
$$;

-- 20261122100350_enforcement_hardening.sql body plus deleted_by_owner_at.
create or replace function visibility.message_visible(m public.messages)
  returns boolean language sql stable security definer set search_path = '' as $$
  select m.removed_at is null and m.deleted_by_owner_at is null and not visibility.is_banned(m.sender_id);
$$;

-- Mirror of MediaItemContext.parentGone (negated). A comment's parent post
-- counts too. Avatars have no such parent.
create function visibility.media_parent_live(m public.media_items)
  returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when m.post_id is not null then exists (
      select 1 from public.posts p
       where p.id = m.post_id and p.removed_at is null and p.deleted_by_owner_at is null)
    when m.comment_id is not null then exists (
      select 1 from public.comments c join public.posts p on p.id = c.post_id
       where c.id = m.comment_id and c.removed_at is null and c.deleted_by_owner_at is null
         and p.removed_at is null and p.deleted_by_owner_at is null)
    when m.message_id is not null then exists (
      select 1 from public.messages x
       where x.id = m.message_id and x.removed_at is null and x.deleted_by_owner_at is null)
    else true
  end;
$$;

-- For everyone else the parent's own visibility already hides the row; this
-- closes the uploader branch of media_select. Views and the storage SELECT
-- policy read through media_items, so they follow.
create policy media_items_parent_live on public.media_items as restrictive for select to authenticated
  using (visibility.media_parent_live(media_items));

-- 20261122100350_enforcement_hardening.sql body; the uploader branch also
-- needs a live parent.
create or replace function visibility.media_url_permitted(m public.media_items, is_within_family_space boolean, is_uploader boolean)
  returns boolean language sql stable set search_path = '' as $$
  select (is_uploader and m.classification <> 'removed' and visibility.viewer_reads_app()
          and visibility.media_parent_live(m))
      or visibility.levels_visible(m, is_within_family_space);
$$;

-- --- purge: kept content once no hold covers it --------------------------------------
-- 20261122100350_enforcement_hardening.sql body, plus the kept content,
-- deleted first so its retained media detaches and the media delete below
-- takes what is due.
create or replace function moderation.purge_removed_media()
  returns integer language plpgsql set search_path = '' as $$
declare
  v_days integer := (select c.removed_media_hold_days from moderation.moderation_config c);
  v_deleted integer;
begin
  perform set_config('moderation.purge_removed_media', 'on', true);
  delete from public.messages x where x.deleted_by_owner_at is not null and not moderation.message_held(x.id);
  delete from public.comments c where c.deleted_by_owner_at is not null and not moderation.comment_held(c.id);
  delete from public.posts p where p.deleted_by_owner_at is not null and not moderation.post_held(p.id);
  delete from public.media_items m
   where not moderation.media_held(m)
     and (
       (m.classification = 'removed'
        and coalesce(
              (select max(d.created_at) from moderation.media_decisions d where d.media_item_id = m.id),
              m.classified_at
            ) < now() - make_interval(days => v_days))
       or (m.detached_at is not null and m.classification <> 'removed')
     );
  get diagnostics v_deleted = row_count;
  perform set_config('moderation.purge_removed_media', 'off', true);

  update moderation.conduct_cases c
     set content_snapshot = null
   where c.content_snapshot is not null
     and c.status = 'resolved'
     and c.resolved_at < now() - make_interval(days => v_days)
     and not exists (
       select 1 from moderation.legal_holds h
        where h.released_at is null
          and (h.post_id = c.post_id or h.comment_id = c.comment_id
               or h.message_id = c.message_id or h.user_id = c.subject_user_id)
     );
  return v_deleted;
end;
$$;

-- --- 4: unsending is not messaging ------------------------------------------------------
drop trigger messages_account_update_guard on public.messages;
create trigger messages_account_update_guard before update on public.messages
  for each row execute function public.account_update_guard('interaction');
drop policy messages_account_update on public.messages;
create policy messages_account_update on public.messages as restrictive for update to authenticated
  using (true) with check (visibility.account_write_allowed('interaction'));

create function public.messages_text_guard()
  returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.text, new.edited_at) is distinct from (old.text, old.edited_at)
     and not visibility.account_write_allowed('message') then
    raise exception 'account restricted: message' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger messages_text_guard before update on public.messages
  for each row execute function public.messages_text_guard();

-- --- 5: counts for app readers only ------------------------------------------------------
-- 20261122100250_enforcement_fixes.sql bodies behind viewer_reads_app.
-- create or replace keeps the 20261122100350 grants.
create or replace function public.follower_count(target uuid)
  returns integer language sql stable security definer set search_path = '' as $$
  select case when visibility.viewer_reads_app() then (
    select count(*)::int from public.follows f
     where f.followed_id = target and not visibility.is_banned(f.follower_id)
  ) else 0 end;
$$;

create or replace function public.following_count(target uuid)
  returns integer language sql stable security definer set search_path = '' as $$
  select case when visibility.viewer_reads_app() then (
    select count(*)::int from public.follows f
     where f.follower_id = target and not visibility.is_banned(f.followed_id)
  ) else 0 end;
$$;

create or replace function public.group_member_count(target uuid)
  returns integer language sql stable security definer set search_path = '' as $$
  select case when visibility.viewer_reads_app() then (
    select count(*)::int from public.group_members m
     where m.group_id = target and not visibility.is_banned(m.user_id)
  ) else 0 end;
$$;

create or replace function public.family_space_member_count(target uuid)
  returns integer language sql stable security definer set search_path = '' as $$
  select case
    when visibility.viewer_reads_app() and visibility.viewer_in_family_space(target)
      then (select count(*)::int from public.family_space_members m
             where m.space_id = target and not visibility.is_banned(m.user_id))
  end;
$$;

-- --- 2: one appeal per appealed decision ---------------------------------------------------
-- decision_id: the item's latest media_decisions row when the appeal was
-- filed; null for an AI decision. Decisions are never deleted.
alter table moderation.classification_appeals
  add column decision_id uuid references moderation.media_decisions (id);
drop index moderation.uq_classification_appeal_open;
create unique index uq_classification_appeal_decision
  on moderation.classification_appeals (media_item_id, appellant_id, coalesce(decision_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- 20261122100350_enforcement_hardening.sql body; idempotency keys on the decision.
create or replace function public.appeal_classification(
  p_media_item_id uuid,
  p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uploader_id uuid;
  v_classification public.media_classification;
  v_decision uuid;
  v_existing uuid;
  v_review_id uuid;
  v_appeal_id uuid;
begin
  if not visibility.account_write_allowed('appeal') then
    raise exception 'account restricted: appeal' using errcode = '42501';
  end if;

  select m.uploader_id, m.classification
    into v_uploader_id, v_classification
    from public.media_items m
   where m.id = p_media_item_id;

  -- One message for "no such media" and "not yours" (no probing).
  if v_uploader_id is null or v_uploader_id <> auth.uid() then
    raise exception 'media not found or not yours';
  end if;

  if v_classification not in ('contains_women', 'pending_review', 'removed') then
    raise exception 'this media has no classification to appeal';
  end if;

  if v_classification <> 'removed' and visibility.is_banned(auth.uid()) then
    raise exception 'account restricted: appeal' using errcode = '42501';
  end if;

  select d.id into v_decision
    from moderation.media_decisions d
   where d.media_item_id = p_media_item_id
   order by d.created_at desc
   limit 1;

  select a.id into v_existing
    from moderation.classification_appeals a
   where a.media_item_id = p_media_item_id
     and a.appellant_id = auth.uid()
     and a.decision_id is not distinct from v_decision;
  if v_existing is not null then
    return v_existing;
  end if;

  insert into moderation.review_queue (
    reason, status, media_item_id, post_id, comment_id, message_id, subject_user_id
  )
  select 'ai_classification_appeal', 'pending', m.id, m.post_id, m.comment_id,
         m.message_id, m.uploader_id
    from public.media_items m
   where m.id = p_media_item_id
  returning id into v_review_id;

  insert into moderation.classification_appeals (
    media_item_id, appellant_id, note, review_queue_id, decision_id
  ) values (
    p_media_item_id, auth.uid(), p_note, v_review_id, v_decision
  )
  returning id into v_appeal_id;

  return v_appeal_id;
end;
$$;

-- --- grants ----------------------------------------------------------------------------------
revoke all on function
  visibility.media_parent_live(public.media_items),
  public.messages_text_guard()
  from public, anon;
grant execute on function visibility.media_parent_live(public.media_items) to authenticated, service_role;

-- 7: no moderation function is executable by a client role.
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'moderation'::regnamespace loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
-- They had service_role only through PUBLIC.
grant execute on function
  moderation.ack_orphaned_objects(text[]),
  moderation.claim_orphaned_objects(integer),
  moderation.claim_classification_jobs(integer, text),
  moderation.fail_classification_job(uuid, text),
  moderation.attach_redaction(uuid, text, integer, numeric, text, text, boolean),
  moderation.get_pipeline_config(),
  moderation.purge_expired_scores(),
  moderation.message_held(uuid),
  moderation.comment_held(uuid),
  moderation.post_held(uuid)
  to service_role;
