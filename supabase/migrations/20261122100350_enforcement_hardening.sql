-- ============================================================================
-- Phase 8a — enforcement hardening (security review of tasks 3–5, 2026-11-28)
--
-- Spec: docs/plans/phase-8a-tasks.md Task 6b; plan §2 forks 16, 19, 22, §3.6,
-- §4.4. Each section names its finding. Why each one matters:
--
-- H1  Removed media is evidence kept for removed_media_hold_days (fork 22), and
--     a legal hold freezes deletion. A client could delete the row (or the post
--     carrying it) and the orphan queue would then delete the bytes. Now a
--     removed or held media row is deleted only inside purge_removed_media, by
--     any role, and its storage object not by its owner. Deleting the parent
--     post, comment or message still works: the row is detached first (parent
--     FK null, detached_at set), hidden from the app, and the purge later
--     deletes row and bytes together, so bytes are never orphaned nor early.
-- M1  A suspended user could still edit message text.
-- U   A blocked client UPDATE matched zero rows silently; it now raises
--     (coordinator request from the mobile track).
-- M2  "A banned user's own session sees nothing but my_account_restriction."
-- M3  A staff JWT is an authenticated JWT: it read public app content through
--     the ordinary policies. Staff read only through console.* (Task 7+).
--     M2 and M3 share one predicate, visibility.viewer_reads_app().
-- M4  A removed message stayed visible to both parties; a banned sender's
--     messages and requests stayed visible to the other party.
-- M5  Re-uploading the bytes of removed media went to the classifier afresh.
-- M6  A client could insert a media row pointing blurred_storage_path at any
--     object, which media_items_visible would then serve as the redacted copy.
-- L1  appeal_classification was executable by PUBLIC, did not check the
--     account state, and could not appeal a removal.
-- L2  Count and 0002 helper functions kept the default PUBLIC execute; any
--     signed-in user could probe visibility.is_banned for any id.
-- L3  staff.require was STABLE (a call whose result is unused may be skipped).
--     Every new staff / console function must revoke PUBLIC explicitly: a
--     per-schema default privilege cannot take back the global PUBLIC grant.
-- L4  Statuses other than active/banned (frozen, pending_deletion, deleted, the
--     unused suspended) were treated as active by account_write_allowed.
-- L5  A suspended user could create a group or a Family Space (Claude's call:
--     creating one is content creation; joining stays allowed, §10 q5).
-- L6  A client could set avatar_media_id to anyone's media row.
-- L7  A penalized user could read the staff ids on their moderation_actions.
-- R   A dangerous_content report against a user went to lane standard; §3.6
--     ("every dangerous_content report" is urgent) wins over the §3.5 row.
-- C   A conduct case died with its content (FK cascade), so a user could
--     erase the case against them by deleting the post. The FKs now set null,
--     and the case keeps a text snapshot taken at creation (no media), purged
--     with removed media after the hold unless a legal hold covers it
--     (legal #29).
-- ============================================================================

-- --- H1: removed and held media cannot be deleted by a client -----------------
-- Same hold reach as purge_removed_media: the item, its parent, its uploader.
create function moderation.media_held(m public.media_items)
  returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from moderation.legal_holds h
     where h.released_at is null
       and (h.media_item_id = m.id or h.post_id = m.post_id or h.comment_id = m.comment_id
            or h.message_id = m.message_id or h.user_id = m.uploader_id)
  );
$$;

-- Only inside purge_removed_media (its transaction-local flag), for every
-- role. A client JWT is refused even with the flag: any role can set a custom
-- setting, and authenticated holds DELETE on media_items (media_delete_own).
-- The JWT role, not current_user, tells a client: an FK cascade runs as the
-- table owner.
create function moderation.guard_media_delete()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (old.classification = 'removed' or moderation.media_held(old))
     and (auth.jwt() ->> 'role' in ('authenticated', 'anon')
          or coalesce(current_setting('moderation.purge_removed_media', true), '') <> 'on') then
    raise exception 'media is retained by moderation' using errcode = '42501';
  end if;
  return old;
end;
$$;

-- Detaching: a retained row loses its parent so the parent can go. Parentless
-- is legal only for a detached row; clients cannot reach that state (no
-- client UPDATE policy on media_items; the insert policy requires an owned
-- parent).
alter table public.media_items add column detached_at timestamptz;
alter table public.media_items drop constraint media_exactly_one_parent;
alter table public.media_items add constraint media_exactly_one_parent check (
  num_nonnulls(post_id, comment_id, message_id, profile_id) = case when detached_at is null then 1 else 0 end
);

-- BEFORE DELETE on the parent, so the FK cascade that follows finds nothing.
-- Fires on cascades too (a post's comments) and for the draft-cleanup cron.
-- media_decisions, legal_holds, classification appeals and review tasks keep
-- pointing at the row by id. Avatars (profile_id) are not detached: a profile
-- is deleted only with its account, which also cascades by uploader_id.
create function moderation.detach_retained_media()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.media_items m
     set post_id = null, comment_id = null, message_id = null, detached_at = now()
   where case tg_table_name
           when 'posts' then m.post_id
           when 'comments' then m.comment_id
           else m.message_id
         end = old.id
     and (m.classification = 'removed' or moderation.media_held(m));
  return old;
end;
$$;

create trigger posts_detach_retained_media before delete on public.posts
  for each row execute function moderation.detach_retained_media();
create trigger comments_detach_retained_media before delete on public.comments
  for each row execute function moderation.detach_retained_media();
create trigger messages_detach_retained_media before delete on public.messages
  for each row execute function moderation.detach_retained_media();

-- A detached row has no place in the app, its uploader included (every read
-- path goes through media_items RLS: the views are security_invoker, and the
-- storage SELECT policy reads media_items_visible). Console RPCs read by id.
create policy media_items_attached on public.media_items as restrictive for select to authenticated
  using (detached_at is null);

-- Review tasks follow their media, not the parent: a removal appeal on
-- detached media must survive the post. A task's media row still cascades it.
alter table moderation.review_queue
  drop constraint review_queue_post_id_fkey,
  drop constraint review_queue_comment_id_fkey,
  drop constraint review_queue_message_id_fkey,
  add constraint review_queue_post_id_fkey
    foreign key (post_id) references public.posts (id) on delete set null,
  add constraint review_queue_comment_id_fkey
    foreign key (comment_id) references public.comments (id) on delete set null,
  add constraint review_queue_message_id_fkey
    foreign key (message_id) references public.messages (id) on delete set null;

create trigger media_items_guard_delete
  before delete on public.media_items
  for each row execute function moderation.guard_media_delete();

-- Storage API deletes go through storage.objects RLS: the owner of the object
-- may not delete the bytes of their own removed or held media. Answers only
-- about the caller's own media, so it cannot probe anyone else's holds.
create function visibility.media_object_frozen(path text)
  returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.media_items m
     where (m.storage_path = path or m.blurred_storage_path = path)
       and m.uploader_id = auth.uid()
       and (m.classification = 'removed' or moderation.media_held(m))
  );
$$;

create policy media_objects_retained on storage.objects as restrictive for delete to authenticated
  using (not visibility.media_object_frozen(name));

-- 20261122100300_moderation_console.sql body, plus: the delete flag
-- (transaction local, like moderation.purging), detached rows whose hold was
-- released (they would otherwise stay forever), and the case snapshots
-- (section C). The orphan queue is unchanged: this delete queues the bytes.
create or replace function moderation.purge_removed_media()
  returns integer language plpgsql set search_path = '' as $$
declare
  v_days integer := (select c.removed_media_hold_days from moderation.moderation_config c);
  v_deleted integer;
begin
  perform set_config('moderation.purge_removed_media', 'on', true);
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

-- --- M1 + blocked updates raise -------------------------------------------------
-- The restrictive UPDATE guards of 20261122100200 used USING, so a blocked
-- update (a suspended user publishing a draft) matched zero rows and returned
-- no error: the client could not tell "blocked" from "done". Now a BEFORE
-- UPDATE trigger raises 'account restricted: <action>' (42501) for client
-- roles, and the policy moves to WITH CHECK, which raises too, as the second
-- layer. Inserts already raise through WITH CHECK. Deletes still filter (a
-- banned user's delete matches nothing); they have no WITH CHECK to move to.
-- Same table → action map as 20261122100200, except messages → message (M1).
create function public.account_update_guard()
  returns trigger language plpgsql set search_path = '' as $$
begin
  -- current_user is the caller's role here (not SECURITY DEFINER); FK actions
  -- and console RPCs run as the owner and pass.
  if current_user in ('authenticated', 'anon') and not visibility.account_write_allowed(tg_argv[0]) then
    raise exception 'account restricted: %', tg_argv[0] using errcode = '42501';
  end if;
  return new;
end;
$$;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('posts', 'post'), ('comments', 'comment'), ('messages', 'message'),
      ('post_audiences', 'interaction'), ('polls', 'interaction'), ('poll_options', 'interaction'),
      ('post_tags', 'interaction'), ('conversations', 'interaction'), ('message_requests', 'interaction'),
      ('media_items', 'interaction'), ('reports', 'report'), ('profiles', 'interaction'),
      ('filter_settings', 'interaction'), ('follows', 'interaction'), ('blocks', 'interaction'),
      ('post_likes', 'interaction'), ('comment_likes', 'interaction'), ('post_saves', 'interaction'),
      ('user_mutes', 'interaction'), ('suggestion_feedback', 'interaction'), ('group_members', 'interaction'),
      ('family_space_members', 'interaction'), ('groups', 'interaction'), ('family_spaces', 'interaction')
    ) as m(tbl, on_update)
  loop
    execute format('drop policy %I on public.%I', t.tbl || '_account_update', t.tbl);
    execute format(
      'create policy %I on public.%I as restrictive for update to authenticated using (true) with check (visibility.account_write_allowed(%L))',
      t.tbl || '_account_update', t.tbl, t.on_update);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.account_update_guard(%L)',
      t.tbl || '_account_update_guard', t.tbl, t.on_update);
  end loop;
end;
$$;

-- --- M2 + M3: who reads the app at all --------------------------------------------
-- A caller with a profile that is not banned, and not a staff account. Mirror
-- of `viewer.banned` in canViewPost / canViewComment / canViewMedia /
-- isMediaRowVisible / canViewProfilePhoto; staff have no profile.
create function visibility.viewer_reads_app()
  returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.account_status <> 'banned'
  ) and not visibility.is_staff();
$$;

-- Every app table. moderation_actions stays readable: it is the penalized
-- user's own record (column-limited, L7). A bare call, not `(select …)`: a
-- sublink in a SELECT policy of posts would trip Postgres's recursion check
-- under posts_insert_own / posts_update_own, which query posts themselves.
do $$
declare
  t text;
begin
  foreach t in array array[
    'posts', 'comments', 'media_items', 'profiles', 'messages', 'conversations',
    'message_requests', 'follows', 'post_likes', 'comment_likes', 'post_saves',
    'groups', 'group_members', 'family_spaces', 'family_space_members',
    'post_audiences', 'polls', 'poll_options', 'post_tags', 'blocks', 'user_mutes',
    'filter_settings', 'suggestion_feedback', 'reports'
  ] loop
    execute format(
      'create policy %I on public.%I as restrictive for select to authenticated using (visibility.viewer_reads_app())',
      t || '_app_reader', t);
  end loop;
end;
$$;

-- SECURITY DEFINER paths bypass RLS, so the predicates carry it too.
-- 20261122100200_account_enforcement.sql bodies plus viewer_reads_app.
-- comment_visible calls post_visible; media_items_visible and the storage
-- policy call media_url_permitted / levels_visible.
create or replace function visibility.post_visible(p public.posts)
  returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    visibility.viewer_reads_app()
    and p.removed_at is null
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

create or replace function visibility.levels_visible(m public.media_items, is_within_family_space boolean)
  returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when not visibility.viewer_reads_app() then false
    when m.classification is null or m.classification in ('unclassified', 'pending_review', 'removed') then false
    when m.sex_level is null or m.violence_level is null
      or m.religion_level is null or m.addictions_level is null then false
    else coalesce((
      select (is_within_family_space or m.sex_level <= fs.max_sex_level)
         and m.violence_level   <= fs.max_violence_level
         and m.religion_level   <= fs.max_religion_level
         and m.addictions_level <= fs.max_addictions_level
        from public.filter_settings fs
       where fs.user_id = auth.uid()
    ), false)
  end;
$$;

create or replace function visibility.media_url_permitted(m public.media_items, is_within_family_space boolean, is_uploader boolean)
  returns boolean language sql stable set search_path = '' as $$
  select (is_uploader and m.classification <> 'removed' and visibility.viewer_reads_app())
      or visibility.levels_visible(m, is_within_family_space);
$$;

create or replace function visibility.avatar_permitted(avatar_media uuid)
  returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when avatar_media is null then true
    when not visibility.viewer_reads_app() then false
    when visibility.is_banned((select mi.uploader_id from public.media_items mi where mi.id = avatar_media)) then false
    when (select mi.uploader_id from public.media_items mi where mi.id = avatar_media) = auth.uid()
      then (select mi.classification from public.media_items mi where mi.id = avatar_media) <> 'removed'
    else visibility.levels_visible(
      (select mi from public.media_items mi where mi.id = avatar_media),
      not visibility.viewer_filters_avatars()
    )
  end;
$$;

-- --- M4: removed messages, banned senders --------------------------------------------
-- Row predicates (the post_visible pattern) so the policies need no grant on
-- visibility.is_banned (L2).
create function visibility.message_visible(m public.messages)
  returns boolean language sql stable security definer set search_path = '' as $$
  select m.removed_at is null and not visibility.is_banned(m.sender_id);
$$;

create function visibility.message_request_visible(r public.message_requests)
  returns boolean language sql stable security definer set search_path = '' as $$
  select not visibility.is_banned(r.sender_id);
$$;

create policy messages_hidden on public.messages as restrictive for select to authenticated
  using (visibility.message_visible(messages));
create policy message_requests_hidden on public.message_requests as restrictive for select to authenticated
  using (visibility.message_request_visible(message_requests));

-- --- M5: removed bytes stay removed ---------------------------------------------------
-- 20261030100100_content_levels.sql body plus 'removed' sources, preferred
-- over a cleared copy of the same bytes (fail closed).
create or replace function moderation.find_resolved_by_hash(p_sha256 text, p_dhash text, p_exclude uuid)
  returns table (media_item_id uuid, classification public.media_classification,
                 sex_level smallint, violence_level smallint, religion_level smallint, addictions_level smallint)
  language sql stable set search_path = '' as $$
  select m.id, m.classification, m.sex_level, m.violence_level, m.religion_level, m.addictions_level
    from public.media_items m
   where m.id is distinct from p_exclude
     and m.classification in ('general', 'contains_women', 'removed')
     and p_sha256 is not null
     and m.content_sha256 = p_sha256
   order by m.classification = 'removed' desc, m.classified_at desc nulls last
   limit 1;
$$;

-- 20261030100100_content_levels.sql body plus the removed copy: it records a
-- media_decisions row propagated from the source's latest decision (fork 19,
-- ADR 0025), so the purge clock and an overturn treat it as a copy the
-- decision touched. No conduct case: that is for the decided task's uploader
-- only. 'removed' without a decided dedupe source is refused.
create or replace function moderation.complete_classification_job(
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
  p_content_dhash text default null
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
    woman_probability, resolved_classification, levels
  ) values (
    p_media_item_id, p_provider, p_model_id, p_verdict, p_confidence,
    p_woman_probability, p_classification, coalesce(p_levels, p_ai_levels)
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

-- --- M6: the redacted copy is pipeline-set only ---------------------------------------------
create policy media_items_no_blur_path on public.media_items as restrictive for insert to authenticated
  with check (blurred_storage_path is null);

-- --- L1: appeal_classification -------------------------------------------------------------
-- 20260922000006_classification_appeal.sql body plus: the account check, a
-- banned user may appeal a removal only, and 'removed' is appealable (the
-- uploader's appeal is the second pair of eyes, fork 11; the review RPCs keep
-- the original decider off it, and the lane trigger files it in `images`).
-- Idempotency becomes one OPEN appeal per uploader per item, as the table
-- comment always said: with the old unique key, appealing a removal after an
-- earlier (resolved) appeal on the same item silently filed nothing.
alter table moderation.classification_appeals
  drop constraint classification_appeals_media_item_id_appellant_id_key;
create unique index uq_classification_appeal_open
  on moderation.classification_appeals (media_item_id, appellant_id) where status = 'pending';

create or replace function public.appeal_classification(
  p_media_item_id uuid,
  p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uploader_id uuid;
  v_classification public.media_classification;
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

  select a.id into v_existing
    from moderation.classification_appeals a
   where a.media_item_id = p_media_item_id
     and a.appellant_id = auth.uid()
     and a.status = 'pending';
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
    media_item_id, appellant_id, note, review_queue_id
  ) values (
    p_media_item_id, auth.uid(), p_note, v_review_id
  )
  returning id into v_appeal_id;

  return v_appeal_id;
end;
$$;

-- --- L3: staff guards ---------------------------------------------------------------------------
-- The planned `alter default privileges in schema staff revoke execute on
-- functions from public` is not here: Postgres cannot revoke a global default
-- per schema (per-schema defaults only add), so it would be a no-op. Every
-- staff function revokes PUBLIC explicitly instead (house style).
alter function staff.require(staff.staff_role) volatile;

-- --- L4: unknown account statuses fail closed ----------------------------------------------------
-- 20261122100200_account_enforcement.sql body plus the non-active branch.
-- Mirror of accountWriteAllowed's "inactive".
create or replace function visibility.account_write_allowed(action text)
  returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when p.account_status = 'banned' then action = 'appeal'
      when p.account_status <> 'active' then false
      when p.suspended_until > now() then action not in
        ('post', 'comment', 'message', 'message_request', 'profile_edit', 'media_upload')
      else true
    end
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

-- --- L5: creating a group or a Family Space is content creation --------------------------------------
drop policy groups_account_insert on public.groups;
create policy groups_account_insert on public.groups as restrictive for insert to authenticated
  with check (visibility.account_write_allowed('post'));
drop policy family_spaces_account_insert on public.family_spaces;
create policy family_spaces_account_insert on public.family_spaces as restrictive for insert to authenticated
  with check (visibility.account_write_allowed('post'));

-- --- L6: the avatar is the owner's own media ------------------------------------------------------
-- 20261122100250_enforcement_fixes.sql body plus the ownership check. The
-- lookup runs under the caller's RLS, which shows them their own media rows.
create or replace function public.profiles_account_guard()
  returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;  -- service_role, or SECURITY DEFINER code (console RPCs)
  end if;
  if new.account_status is distinct from old.account_status
     or new.suspended_until is distinct from old.suspended_until then
    raise exception 'account state is not client-writable' using errcode = '42501';
  end if;
  if (new.display_name, new.bio, new.avatar_media_id)
       is distinct from (old.display_name, old.bio, old.avatar_media_id)
     and not visibility.account_write_allowed('profile_edit') then
    raise exception 'account restricted: profile_edit' using errcode = '42501';
  end if;
  if new.avatar_media_id is distinct from old.avatar_media_id
     and new.avatar_media_id is not null
     and not exists (
       select 1 from public.media_items m where m.id = new.avatar_media_id and m.uploader_id = new.id
     ) then
    raise exception 'avatar must be the owner''s own media' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- --- L7: penalized users do not see staff ids ------------------------------------------------------
revoke all on public.moderation_actions from anon, authenticated;
grant select (
  id, target_user_id, reason, rule_violated, penalty_type, penalty_duration, appealable,
  appeal_status, created_at, case_id, rule_key, strike_expires_at, ends_at, content_ref,
  appeal_note, appeal_decided_at, reduced_to_action_id
) on public.moderation_actions to authenticated;

-- --- R: every dangerous_content report is urgent -------------------------------------------------------
-- 20261122100300_moderation_console.sql body; only the case lane changes.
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
      case when v_dangerous then 'urgent' else 'standard' end::moderation.lane,
      v_subject_user_id, v_post_id, v_comment_id, v_message_id,
      new.id, new.category, new.reporter_id, new.free_text_explanation
    );
  end if;

  return new;
end;
$$;

-- --- C: a conduct case outlives its content ------------------------------------------------------------
alter table moderation.conduct_cases
  drop constraint conduct_cases_post_id_fkey,
  drop constraint conduct_cases_comment_id_fkey,
  drop constraint conduct_cases_message_id_fkey,
  add constraint conduct_cases_post_id_fkey
    foreign key (post_id) references public.posts (id) on delete set null,
  add constraint conduct_cases_comment_id_fkey
    foreign key (comment_id) references public.comments (id) on delete set null,
  add constraint conduct_cases_message_id_fkey
    foreign key (message_id) references public.messages (id) on delete set null,
  -- {kind, text, author_id, created_at} of the content at creation; no media.
  add column content_snapshot jsonb;

-- Hosted has no cases yet (plan §4.3), so there is nothing to backfill.
create function moderation.fill_content_snapshot()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.content_snapshot := coalesce(
    new.content_snapshot,
    (select jsonb_build_object('kind', 'post', 'text', p.text, 'author_id', p.author_id, 'created_at', p.created_at)
       from public.posts p where p.id = new.post_id),
    (select jsonb_build_object('kind', 'comment', 'text', c.text, 'author_id', c.author_id, 'created_at', c.created_at)
       from public.comments c where c.id = new.comment_id),
    (select jsonb_build_object('kind', 'message', 'text', m.text, 'author_id', m.sender_id, 'created_at', m.created_at)
       from public.messages m where m.id = new.message_id)
  );
  return new;
end;
$$;

create trigger conduct_cases_fill_content_snapshot
  before insert on moderation.conduct_cases
  for each row execute function moderation.fill_content_snapshot();

-- --- grants (L2 and the new functions) ----------------------------------------------------------------
revoke all on function
  public.follower_count(uuid),
  public.following_count(uuid),
  public.group_member_count(uuid),
  public.appeal_classification(uuid, text),
  visibility.avatar_permitted(uuid),
  visibility.viewer_follows(uuid),
  visibility.viewer_in_group(uuid),
  visibility.viewer_in_family_space(uuid),
  visibility.is_blocked_with(uuid),
  visibility.viewer_hides_women(),
  visibility.viewer_filters_avatars(),
  visibility.viewer_reads_app(),
  visibility.message_visible(public.messages),
  visibility.message_request_visible(public.message_requests),
  visibility.media_object_frozen(text)
  from public, anon;
grant execute on function
  public.follower_count(uuid),
  public.following_count(uuid),
  public.group_member_count(uuid),
  public.appeal_classification(uuid, text),
  visibility.avatar_permitted(uuid),
  visibility.viewer_follows(uuid),
  visibility.viewer_in_group(uuid),
  visibility.viewer_in_family_space(uuid),
  visibility.is_blocked_with(uuid),
  visibility.viewer_hides_women(),
  visibility.viewer_filters_avatars(),
  visibility.viewer_reads_app(),
  visibility.message_visible(public.messages),
  visibility.message_request_visible(public.message_requests),
  visibility.media_object_frozen(text)
  to authenticated, service_role;

revoke execute on function visibility.is_banned(uuid) from authenticated;

revoke all on function public.account_update_guard() from public, anon;

revoke all on function
  moderation.media_held(public.media_items),
  moderation.guard_media_delete(),
  moderation.detach_retained_media(),
  moderation.fill_content_snapshot()
  from public, anon, authenticated;
-- purge_removed_media runs as the service role (not SECURITY DEFINER).
grant execute on function moderation.media_held(public.media_items) to service_role;
