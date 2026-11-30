# Data Model — Conceptual Overview

> This is a conceptual entity map, not a SQL schema. It exists to give
> `packages/shared-types` and `packages/visibility-policy` a consistent
> vocabulary before any table is created in Supabase. Refine into actual
> migrations as implementation proceeds; update this doc when the real
> schema diverges meaningfully from what's sketched here.

## Core entities

### User
- `id`, `displayName`, `bio`, `avatarUrl` (or generic avatar fallback)
- `gender`: `'male' | 'female'` — declared at signup, changeable at most
  once per year with a 24-hour delayed activation (`06-settings-spec.md` §4.3.2)
- `genderChangedAt`, `genderChangeEffectiveAt` — for the rate limit + delay
- `filterSettings` → see **FilterSettings** below
- `privacySettings` (post default exposure, who can follow, who can message,
  discoverability in search, read-receipt visibility)
- `accountStatus`: `'active' | 'suspended' | 'frozen' | 'pending_deletion' | 'deleted'`

### FilterSettings (one-to-one with User)
- `contentLevels: { sex, violence, religion, addictions }` — max accepted level
  per group, 0–2 (DB `max_<group>_level`; default sex 0 male / 1 female, others 0;
  see `content-categories.md`)
- `hideContentWithWomen: boolean` — DERIVED (`contentLevels.sex === 0`); in the DB
  `hide_content_with_women` is a generated column, never written
- `hideWomenAccounts: boolean`
- `showSuggestedPosts: boolean` (default `true`, per `01-feed-spec.md` §7.1)
- `genderSeparationInMessages: boolean` (default `false`, per `09-messages-spec.md` §5.2.1)
- `genderSeparationInSearch: boolean` (default `false`, per `08-search-spec.md` §3.2.1)
- `filterAppliesToAvatars: boolean` ("filter sensitivity," `06-settings-spec.md` §3.3)

This is the object `packages/visibility-policy` consumes for every
classification-based check. There should be exactly one of these per user;
don't let individual screens read denormalized copies of these flags.

### Post
- `id`, `authorId`, `createdAt`, `text`, `editedAt`
- `exposure`: `'public' | 'followers' | 'group:<groupId>' | 'family_space:<spaceId>'`
- `sourceContext`: which surface it was created from (profile / group / family
  space) — drives the source label shown in the feed (`01-feed-spec.md` §2.3.4)
- `mediaItems`: ordered list of **MediaItem**
- `poll`, `locationTag` (place name only, never coordinates — `02-post-creation-spec.md` §3.5)
- `taggedUserIds`

### MediaItem
- `id`, `postId` (or `commentId` / `messageId` / `profileId` — media is
  polymorphic across surfaces, see the table in `visibility-model.md` §4;
  `profileId` is the avatar/profile-photo case — avatars are real classified
  media, per invariant #8, not a bare URL)
- `uploaderId`: author of the parent surface, denormalized so the frozen-media
  and block visibility checks avoid a parent join (see impl notes below)
- `storageUrl` (original, never exposed directly to a filtered viewer)
- `classification`: `'unclassified' | 'general' | 'pending_review' | 'contains_women'`
- `classificationConfidence`: raw model score — **not stored on this row and
  not exposed to clients.** It belongs to the pipeline's job record (Phase 3);
  only the resolved `classification` enum lives here.
- `classifiedAt`

### Comment
- `id`, `postId`, `authorId`, `parentCommentId` (nullable — null means
  top-level, non-null means level-2 reply; no level-3 nesting per
  `03-single-post-spec.md` §3.1)
- `text`, `mediaItems` (subject to the same classification pipeline)

### Group
- `id`, `name`, `description`, `color` (from a fixed palette), `icon`
- `visibility`: `'public' | 'private_visible' | 'private_hidden'`
  (`04-group-page-spec.md` §4)
- `postingPolicy`: `'open' | 'approval_required' | 'admin_only'`
- `adminUserIds`

### FamilySpace
- `id`, `name`, `adminUserId`
- `contentRules` (admin-defined; standard classification filtering does not
  apply for members inside this space — see `visibility-model.md` §8)
- Membership requires mutual accepted invite — no implicit membership.

### Follow
- `followerId`, `followedId`, `createdAt`
- Asymmetric (Instagram-style), per `00a-knowledge-base-fb-vs-ig.md` §6.3 and
  confirmed across the screen specs (profile shows follower/following counts
  without symmetric "friendship").

### Block
- `blockerId`, `blockedId`, `createdAt`
- Enforced as mutual invisibility in both directions — see
  `07-moderation-spec.md` §7.

### Message / Conversation / MessageRequest
- Conversations are 1:1 only for MVP (no group DMs — explicitly deferred,
  `09-messages-spec.md` §7).
- A `MessageRequest` is created instead of a `Message` when the sender is
  not followed by the recipient and no prior conversation exists
  (`09-messages-spec.md` §3.2). Accepting converts it into a normal
  conversation thread.

### Report
- `id`, `reporterId`, `targetType` (`post|comment|message|user`), `targetId`
- `category`, `freeTextExplanation`
- `status`: always routes to human review — never auto-resolved
  (`07-moderation-spec.md` §3.1)

### ModerationAction
- `id`, `targetUserId`, `decidedByModeratorId`, `reason`, `ruleViolated`
- `penaltyType`, `penaltyDuration`, `appealable: true`
- `appealStatus`, `appealDecidedByModeratorId` (`07-moderation-spec.md` §6.3;
  since Phase 8 "different" applies to reviewers' media decisions only, see
  the Phase 8 notes below)

## Notes for the Supabase implementation

- Every table that holds user-generated content needs RLS policies that
  consult `FilterSettings` + the row's `exposure`/`classification` — see
  `visibility-model.md` §6. Plan the RLS policies for `Post`, `Comment`,
  and `MediaItem` first; they're the highest-traffic, highest-risk tables.
- `MediaItem.storageUrl` should sit behind a signed-URL or RLS-protected
  storage policy — never a publicly guessable static URL — since a filtered
  viewer must not be able to fetch the underlying file even if they obtain
  its reference some other way.

## Phase 1 implementation notes (where the schema diverged from this sketch)

The conceptual map above became `supabase/migrations/*.sql`. Where the concrete
schema made a deliberate choice, it's recorded here (this doc is the sketch; the
migrations are authoritative):

- **`FilterSettings` is its own table** (`filter_settings`, 1:1 with `profiles`,
  typed boolean columns) rather than a jsonb blob — so RLS predicates read
  individual flags directly and each flag stays independently editable
  (defaults-are-not-rules). `hideWomenAccounts` is stored but **not enforced**:
  `visibility-policy` exposes no rule for it (see the open-questions backlog,
  §J).
- **Avatars are real `media_items`** via a `profile_id` polymorphic branch, with
  `profiles.avatar_media_id` referencing the current one — so profile photos go
  through the same classification pipeline as any other media (invariant #8),
  and `canViewProfilePhoto` reads a genuine classification.
- **`media_items.uploader_id`** denormalizes the parent author (immutable) so the
  "uploader sees their own frozen media" and block checks need no parent join.
- **Enforcement is two-layer, both derived from `visibility-policy`:** RLS
  policies (exposure axis + blocks + frozen carve-out) plus two
  `security_invoker` read models — `media_items_visible` and `profiles_visible`
  — that withhold `storage_path`/`avatar` and set an `is_filtered` /
  `avatar_filtered` flag for viewers the classification filter applies to
  (the "placeholder, not leak" behaviour of visibility-model §6).
- **"Number without list"** (invariant #5) is `follower_count` /
  `following_count` / `group_member_count` SECURITY DEFINER functions; the
  underlying follow/membership rows are SELECT-visible only to their owner.
- Every rule above is proven to agree with `packages/visibility-policy` by the
  parity suite in `packages/db-testing` (ADR 0006).

## Phase 4 implementation notes (migrations `20261020120000`, `20261020120100`)

- **`Post.exposure` is now `post_audiences`** (`post_id, kind, group_id,
  space_id, position`), one or more rows per post (ADR 0017); the
  `exposure_*` columns on `posts` are gone. `profiles.default_post_exposure`
  stays single-valued.
- **`posts.status` (`draft | published`), `published_at`, `quoted_post_id`**
  (`on delete set null`). Drafts are author-only (ADR 0015);
  `purge_abandoned_drafts(interval)` is service-role only and is scheduled
  hourly with pg_cron when the extension is available (migration
  `20261020130100`; skipped on PGlite/CI). Deleting any `media_items` row
  queues its `storage_path` / `blurred_storage_path` in
  `moderation.orphaned_objects`; the moderation worker removes those bucket
  objects and acknowledges them on each scheduled pass (ADR 0015).
- **`family_space_member_count(uuid)`** (SECURITY DEFINER, count only): a number
  for members of that Family Space, NULL for everyone else. Mirror:
  `canViewFamilySpaceMemberCount`.
  Published posts lock audience/source/quote against client roles
  (`posts_guard`).
- **New private tables:** `post_likes`, `comment_likes`, `post_saves`,
  `user_mutes(muter_id, muted_id)`, `suggestion_feedback(viewer_id,
  target_user_id, kind: less_like_this | dont_suggest)`. Each row is visible
  only to its owner (ADR 0014, 0016).
- **`comments.reply_to_user_id`**, always derived by the `comments_normalize_reply`
  trigger (two levels; a reply to a reply is re-parented onto the level-1
  root).
- **Read functions:** `post_stats`, `comment_stats` (counts without lists),
  `post_media_json`, `feed_page` (the ranking seam, ADR 0013), `spaces_rail`,
  `follow_suggestions`. Visibility SQL mirrors: `post_visible`,
  `comment_visible`, `audience_satisfied`, `audience_set_valid`,
  `can_share_internally`, `can_copy_external_link`, `feed_placement`,
  `can_suggest_user`, `post_publish_problem`.
- Statuses, polls and tagging have no tables yet (out of Phase 4).

## Phase 8a implementation notes (migrations `20261122100000` … `20261122100500`)

Full behaviour is in `moderation-pipeline.md` §4–7a and `visibility-model.md`
§4b. This section lists only the schema.

**New schemas.**

- **`staff`.** Closed to every client role; RLS on; not exposed.
  - `staff.members(user_id → auth.users, display_name, role staff_role
    reviewer|admin|senior_admin, active, invited_by, created_at,
    deactivated_at)`;
  - `staff.review_entries(user_id, session_id, acknowledged_at)`;
  - guards `staff.current_role()` and `staff.require(min)`;
  - service-role writes go through `moderation.staff_upsert_member`.
- **`console`.** Functions only, exposed through PostgREST. It is the staff API,
  with no tables.

**New tables in `moderation`.** All are service-role only; staff read them
through `console.*`.

- `moderation_config`: one row holding the AI-answer mode, claim and case-lock
  minutes, SLA minutes per lane, the at-risk ratio, `strike_days`, `ladder`,
  `removed_media_hold_days`, `audit_retention_days` and `price_per_1k`.
- `sla_pauses(starts_at, ends_at, label)`.
- `rules(key, track ladder|direct, default_penalty, name_he, description_he)`.
- `review_skips(task_id, reviewer_id, reason)`.
- `media_decisions`: `media_item_id`, `task_id`, `reviewer_id`, `levels` or
  `prohibited_group`, `previous_classification`, `previous_levels`,
  `propagated_from`, `ai_levels`, `ai_mode`. It survives the media's purge (FKs
  set null).
- `conduct_cases`:
  - `kind`, `lane`, `status`, `sla_due_at`;
  - `subject_user_id`, `post_id` / `comment_id` / `message_id` (set null on
    delete), `media_decision_id`;
  - report fields, appeal fields, `pattern`;
  - `taken_by`, `taken_until`, `resolution`;
  - `content_snapshot jsonb`: the text at creation, with no media, cleared by the
    purge after the hold.
- `legal_holds`: exactly one of media / post / comment / message / user, plus
  `reason`, `set_by`, `released_by`, `released_at`.
- `authority_reports(case_id, agency, reported_on, reference, note,
  recorded_by)`.
- `audit_log`: `bigserial`, append-only, written through `moderation.audit()`.
- `review_media_tickets(staff_user_id, session_id, task_id, media_item_id,
  expires_at)`: the 60-second media tickets.

**Changed tables.**

- `moderation.review_queue` gains `lane`, `sla_due_at`, `claimed_by`,
  `claimed_until`, `skip_count` and `stuck` (generated, `skip_count >= 2`).
  `assigned_to` is dropped. Post, comment and message FKs now set null, so a task
  follows its media and not the parent.
- `moderation.classification_appeals` gains `decision_id`: the appealed
  `media_decisions` row, null for an AI decision. The unique key is now (media,
  appellant, decision).
- `public.moderation_actions` gains `case_id`, `rule_key`, `strike_expires_at`,
  `ends_at`, `content_ref`, `appeal_note`, `appeal_decided_at` and
  `reduced_to_action_id`.
  - Deciders reference `auth.users` (staff have no profile), `on delete
    restrict`.
  - The `appeal_different_moderator` constraint is dropped: two pairs of eyes
    applies to reviewers' media decisions only.
  - `authenticated` reads the user's own rows column-limited, without the decider
    ids or the admin's `reason`.
- `public.profiles.suspended_until`. A suspension is `suspended_until > now()`,
  with no job.
- `public.account_status` gains `banned`. The existing value `suspended` is left
  unused.
- `removed_at` and `deleted_by_owner_at` on `posts`, `comments` and `messages`.
  Both are server-set only: `removed_at` is an admin's removal, and
  `deleted_by_owner_at` marks a row its owner deleted while a legal hold covers
  it.
- `public.media_classification` gains `removed`.
  `media_levels_match_lifecycle` allows a removed row to keep its levels or have
  none.
- `public.media_items.detached_at`: retained media whose parent was deleted.
  `media_exactly_one_parent` allows zero parents only when detached.

**Not built in 8a:** `moderation.abuse_signals` and the dashboards, settings and
staff RPCs (8b).

## Phase 5a implementation notes (migrations `20261130100000` … `20261130100300`)

- **Column privacy on `profiles` (ADR 0026).** Clients may select only `id,
  display_name, bio, avatar_media_id, avatar_preset, created_at, account_status` of
  other users, and update only `display_name, bio, avatar_media_id, avatar_preset,
  default_post_exposure, who_can_follow, discoverable_in_search` of their own row. The
  owner reads everything through `public.my_profile()`; `profiles_visible.gender` is
  the caller's own or NULL. `follow_suggestions` became SECURITY DEFINER with its row
  rules written out.
- **New columns and checks:** `profiles.avatar_preset` (`p01`…`p12`, code-drawn, not
  media), at most one of photo and preset, `display_name` 2–30, `bio` ≤ 300.
- **Read paths:** `profile_card`, `profile_posts`, `profile_grid`, `saved_posts`,
  `my_saved_count`, `my_follow_list` (own lists only), `my_blocked_users`, `group_count`;
  predicates `visibility.profile_visible`, `visibility.is_profile_post`,
  `visibility.can_follow`. Counts are NULL for a profile the caller cannot see.
- **Triggers:** `blocks_after_insert` deletes follows both ways (ADR 0027);
  `profiles_avatar_replaced` deletes the previous avatar row unless it is removed or
  held (ADR 0024).
- Parity: `packages/db-testing` `profile.parity.test.ts`, `personal-area.test.ts`.
