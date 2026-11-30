# Visibility Model

> Derived from `docs/product/00-master-spec.md` §3–4, `00a-knowledge-base-fb-vs-ig.md` §1.1
> and §6.3, and cross-cutting sections in every screen spec. This is the single most
> important architecture document in the repo — read it before writing any query,
> API handler, or screen that touches user-generated content.

## 1. What kind of graph this is

Classic social networks use one of two visibility models:

- **Symmetric (Facebook)**: mutual friendship, both sides see the same thing.
- **Asymmetric (Instagram/Twitter)**: one-way follow, visibility is per-relationship.

Safe-Place uses neither. It uses a **gender-conditioned visibility graph**:
viewing permission is not determined by the relationship between two specific
users, but by a global attribute (declared gender) of the viewer, evaluated
against a classification attribute of the content. This has a structural
consequence that the rest of this document exists to manage: **visibility
rules cannot live in the social-graph layer (follows/membership) at all.**
They live in a separate, orthogonal layer that intersects with every other
piece of content in the system.

## 2. The two independent axes

Every piece of content has **two separate, orthogonal visibility
dimensions**. Confusing them is the single most common bug class to watch
for in review.

### Axis 1 — Exposure (who is the intended circle)

Set explicitly by the author at creation time. Answers "who is this
*addressed* to":

- Public
- Followers only
- Specific group
- Family space

See `docs/product/01-feed-spec.md` §7.3 and `02-post-creation-spec.md` §4.

### Axis 2 — Gender classification (what the content contains)

Set automatically by the LLM classification pipeline at upload time.
Answers "does this media contain women, and how confident is the
classifier":

- `unclassified` (queued/processing — withheld from everyone but the
  uploader until the pipeline resolves it; see §3)
- `general` (low probability — approved automatically)
- `pending_review` (medium probability — frozen until human review)
- `contains_women` (high probability — auto-flagged)

See `docs/architecture/moderation-pipeline.md` for the full state machine.

**Both axes apply simultaneously and independently to every piece of
content.** Exposure determines the *candidate audience*; classification then
filters *within* that audience based on each viewer's personal consumption
settings. Never conflate "private to a group" with "filtered from some
viewers" — a post can be group-only AND visible-to-everyone-in-that-group,
or group-only AND filtered-for-some-members-of-that-group. Both axes are
evaluated on every read.

## 3. The core rule

```
canViewMedia(viewer, mediaItem) =
     (viewer.id == mediaItem.uploaderId AND classification != 'removed')  // the uploader sees their own content
  OR (   viewerSatisfiesExposure(viewer, mediaItem.exposure)
     AND viewerSatisfiesClassification(viewer, mediaItem.classification) )
```

The uploader always sees their own uploaded media — any classification,
including `pending_review` (frozen) and `contains_women`, regardless of their
own filter settings — except `removed` (a prohibited verdict, Phase 8), which
is hidden from everyone. The same principle applies to a user's own profile
photo (`canViewProfilePhoto`), which is also hidden while its owner is banned.
Otherwise:

```
viewerSatisfiesClassification(viewer, mediaItem, liftSex) =
     classification IN ('general', 'contains_women')   // unresolved: withheld everywhere
  AND levels IS NOT NULL
  AND ∀ group: (group == 'sex' AND liftSex)
               OR mediaItem.levels[group] <= viewer.filterSettings.contentLevels[group]
  // liftSex: a Family Space context, or the avatar opt-out on profile photos.
  // Either lifts the sex group only; violence/religion/addictions still apply.
  // 'unclassified', 'pending_review' and 'removed' are false for everyone here, even in
  // a Family Space — the uploader's own access comes from canViewMedia above.
```

Per-group ladders and defaults: `content-categories.md`.

**`unclassified` fails closed.** Classification is asynchronous, so every
upload has a window between the INSERT and the worker's write during which
nothing is known about the content. Serving the original during that window
would show a filtered viewer exactly the media the filter exists to withhold,
with every layer waving it through. The row stays visible so the UI can render
a "processing" state — distinguishable from the filtered state by the
`classification` value served alongside it — but the reference is withheld.
See migration `20260922000001_unclassified_fail_closed.sql`.

**A third filtered state exists in code but is switched off.** With region
blur enabled (ADR 0012), a viewer the filter applies to may be served a
redacted derivative — `is_filtered` true *and* `is_redacted` true — rather than
nothing. It is off by default because it is a product change the screen specs
do not yet describe: `05-personal-area-spec.md` §2.6.3 defines the filtered
state as a placeholder, and the uploader notice's "many users will not be able
to see this media" stops being accurate for a post served blurred.

This function — and only this function, via `packages/visibility-policy` —
decides whether a piece of media is rendered or replaced with a neutral
"filtered content" placeholder. Text content of a post is **never** filtered
by gender classification — only media. A filtered post still shows its text,
author, and metadata; only the image/video is replaced. See
`docs/product/05-personal-area-spec.md` §2.6.3.

## 4. What gets classified

Every media surface in the product, with no exceptions (master spec §4.4,
reinforced in every downstream spec):

| Surface | Spec reference |
|---|---|
| Post media (feed, group, family space) | `00-master-spec.md` §4.4 |
| Comment media | `03-single-post-spec.md` §3.4 |
| Profile photo / avatar | `05-personal-area-spec.md` §2.6.1 |
| Poll option images | `02-post-creation-spec.md` §3.4 |
| Story/status media | `01-feed-spec.md` §2.1.2 |
| Direct message media | `09-messages-spec.md` §4.4 |

If you add a new upload surface, it must be added to this table and wired
into the same pipeline. There is no fast-path that skips classification.

**Since Phase 3 this is enforced rather than promised.** Every one of these
surfaces stores its media as a `media_items` row, and an insert trigger on
that table enqueues the classification job (migration 0008). A surface that
forgets to call the pipeline therefore cannot exist — the row's own insert is
what enqueues it. The parity suite asserts this holds for every parent the
table allows (post, comment, message, profile).

Two notes on the surfaces above:

- **Poll option images** are `media_items` rows parented to their post and
  referenced by `poll_options.image_media_id`, so they are covered by the same
  trigger with no special handling.
- **Story/status media has no table yet** — stories are post-MVP, so there is
  nothing to classify today. When that table lands, its media must be
  `media_items` rows like everything else; do not give it its own storage path.


### 4a. Post surfaces (Phase 4)

Exposure is now a **set** of audiences (ADR 0017): `post_audiences`, visible if
the viewer satisfies ANY audience and there is no block. Rules live in
`visibility-policy` (`canViewPost`, `canViewComment`, `postFeedPlacement`,
`canSharePostInternally`, `canCopyExternalLink`, `canSuggestUserToFollow`,
`isAudienceSetValid`) with SQL mirrors in the `visibility` schema; the parity
suite asserts they agree. `visibility.post_visible` is the one SQL predicate
that RLS, `post_stats` and every read path call. Post TEXT is never
classification-filtered; only media is.

| Surface | How it is enforced |
|---|---|
| Main feed (`feed_page`) | SECURITY INVOKER, so `posts` RLS decides existence; eligibility from `visibility.feed_placement` (`followed` / `suggested` / `none`); media via `media_items_visible` (filtered viewer gets `storage_path` null, `is_filtered` true). Family Space posts and muted authors are never in it. Order is random and is the ranking seam (ADR 0013). |
| Spaces rail (`spaces_rail`) | One card per group/Family Space the caller belongs to, latest-post preview (not from muted authors). The Family Space carve-out applies to the preview media. This and the single post are the only places Family Space posts surface. |
| Single post | Same `posts` RLS; drafts author-only (ADR 0015). |
| Compose media (`02-post-creation-spec.md` §5; ADR 0015) | Attaching an image creates an author-only draft and a `media_items` row (always `unclassified`; the insert trigger enqueues classification), so the pipeline runs while the author types. Others see nothing of a draft; the author sees their own media and a state resolved by `resolveUploaderMediaState` (processing / under review / women-detected notice before publish). Publish never waits on the result. After publish the post is read through the same `posts` RLS and `media_items_visible` as any other. |
| Comments | `comments` RLS via `visibility.comment_visible`: post visible, author neither blocked nor muted. Comment media is `media_items` like any other (`comment_id` parent, read through `media_items_visible`, so a filtered viewer gets `is_filtered` and no path; the commenter alone sees their own item while it is unclassified or frozen). The single-post screen attaches it after an async upload (never awaited), polls the commenter's own item, and shows them the processing / under-review / notice state on their own comment (`03` §3.4). Replies are two levels, normalized by trigger. |
| Likes, saves, mutes, suggestion feedback | Private to their owner (SELECT own rows only). Nobody sees a list of likers (ADR 0016). Mute hides a user's posts from your feed and their comments from you; it is silent and not a block. |
| Counts (`post_stats`, `comment_stats`) | SECURITY DEFINER, ids filtered through `post_visible` / `comment_visible` first; return numbers and the caller's own `viewer_liked` / `viewer_saved`. Comment counts exclude blocked and muted authors. |
| Follow suggestions | Respects the target's `discoverable_in_search` and the viewer's `genderSeparationInSearch`; never drawn from the follow graph or co-membership. |

Audit fixes (migration `20261021100000_audit_fixes`):

- **Media paths are owned.** A client may insert a `media_items` row only with
  `storage_path` (and `blurred_storage_path`) under its own `uploader_id/`
  prefix (RLS `with check`), and `storage_path` is unique. The orphan-queue
  trigger never queues an object another row still references, so a forged
  row can neither mint a signed URL for, nor get the worker to delete, someone
  else's object.
- **The "just published" pin is a SQL read path** (`own_recent_posts`, SECURITY
  INVOKER, placement from `visibility.feed_placement`), not a client query: a
  Family Space post never enters the main feed, even the author's own.
- **No default PUBLIC execute.** Every Phase 4 function is revoked from
  `public, anon` and granted to `authenticated` (and `service_role`); a test
  asserts anon can execute none. New functions must do the same.
- **`published_at` is server-set** (`now()`) at the draft-to-published
  transition; a client-supplied value is ignored.

The Family Space carve-out over audiences is safe only because a Family Space
never mixes with another audience kind (`isAudienceSetValid`, pending Eli's
confirmation, ADR 0017).

### 4b. Staff access, penalties and removed content (Phase 8a)

The moderation console is a deliberate, narrow exception to everything above.
Staff see media that the app withholds. The exception is enforced in the
database, not in the console UI (ADR 0020, ADR 0021). Migrations:
`20261122100000_staff_identity`, `…100200_account_enforcement`,
`…100350_enforcement_hardening`, `…100360_hardening_followups`,
`…100400_console_review_api`, `…100500_console_admin_api`.

#### Staff are not viewers

- **Separate accounts.** Staff accounts are separate Supabase Auth users flagged
  `app_metadata.staff = true`. `handle_new_user` gives them no profile and no
  filter settings.
- **No app reads.** Every app table carries a restrictive SELECT policy
  `<table>_app_reader` using `visibility.viewer_reads_app()`: the caller has a
  profile, is not banned, and is not staff. The SECURITY DEFINER predicates and
  counts check it too: `post_visible`, `media_url_permitted`, `follower_count`
  and the other counts. A staff JWT therefore reads nothing from the app.
- **No app writes.** `visibility.account_write_allowed` is false without a
  profile.
- **No privileges through app RPCs.** App RPCs treat a staff caller as no user
  (`visibility.is_staff()`). For example, `my_account_restriction` answers
  `none`.
- **No table grants.** No client role holds a grant on any table in `staff` or
  `moderation`. `staff` is not an exposed schema (`moderation` is, for the
  pipeline's service-role calls; with no client grants that exposes nothing).

#### The only door: `console.*`

- **SECURITY DEFINER functions only.** The exposed `console` schema holds
  functions only, each SECURITY DEFINER.
- **Role check first.** Each function begins with `staff.require(min_role)`.
  `staff.current_role()` returns a role only for an **active** member whose JWT
  is **`aal2`** (TOTP). Deactivation therefore bites on the next call.
- **Every call is audited.** Each call writes one `moderation.audit_log` row and
  returns purpose-shaped rows, never a table.
- **One exception, `console.me()`.** It is the login probe: it reads only the
  caller's own membership, works at aal1, and writes no audit row.
- **Review-area gate.** Reviewer and up may enter. An admin also needs a
  `staff.review_entries` row for the current JWT `session_id`, written by
  `console.review_enter()` after the "possibly improper media" warning.

#### What a reviewer sees (fork 10, mirror of `reviewerTaskView`)

| Sees | Never sees |
|---|---|
| post or comment text, context kind, group name | uploader or reporter identity: they are "User A" / "User B" |
| task reason, report category, the reporter's note | avatar, user history, Family Space name ("private family space") |
| the uploader's appeal note | message text and the reporter's note on a message (it may quote the message), until Eli rules |
| the AI's levels only in mode `shown`, or after deciding in `blind_then_feedback` | a storage path or a signed URL |

- **The list.** `console.review_list` shows no text and no media.
- **Media.** Bytes come only through a 60-second ticket under an active claim,
  redeemed by the pipeline's `GET /review/media` proxy
  (`moderation-pipeline.md` §4.6).
- **The blur** is wellbeing, not access control.

#### What an admin sees (fork 2, mirror of `adminCaseView`)

- **Never an image.** Media appears as chips `{id, levels | null, removed}`, with
  no path and no thumbnail. An admin sees images only by entering the review area
  as a reviewer.
- **The reporter.** Shown as reliability numbers until
  `console.case_reveal_reporter`, which needs a written reason and is
  audit-logged. A `false_report` decision logs the reveal it implies.
- **Message transcripts.** Text only, the reported message plus 5 before it, and
  10 more per reasoned request. The other party is anonymized and carries no
  message id.
- **Search.** `console.user_search` matches content ids only for content a case
  is about. A transcript therefore cannot be turned into an identity without the
  logged reveal.
- **The user page** (`console.user_get`) shows numbers, never follower,
  membership or content lists (invariant #5 holds for staff). It lists only the
  cases where the user is the subject.

#### Penalties in the app's write paths (ADR 0023)

`visibility.account_write_allowed(action)` is the one SQL statement of
`accountWriteAllowed`:

| Account | Blocked actions |
|---|---|
| banned | everything except `appeal` |
| any other non-`active` status | everything (fail closed) |
| suspended (`suspended_until > now()`) | `post`, `comment`, `message`, `message_request`, `profile_edit`, `media_upload`; creating a group or Family Space counts as `post` |

Browsing, likes, saves, follows, reports, joining groups, accepting Family Space
invites and unsending a message stay allowed while suspended (§10 q5).

The guards that enforce it:

- **Restrictive policies.** Every client-writable table has restrictive
  `<table>_account_insert` / `_update` / `_delete` policies, ANDed with the
  existing permissive ones. `storage.objects` insert has one too.
- **Update triggers.** BEFORE UPDATE triggers raise
  `account restricted: <action>` (42501), so a blocked update is never a silent
  no-op.
- **Column checks:**
  - `profiles_account_guard`: display name, bio and avatar are `profile_edit`;
    account state is never client-writable; an avatar must be the owner's own
    media;
  - `messages_text_guard`: text edits are `message`;
  - `removed_at_guard`: `removed_at` and `deleted_by_owner_at` are server-set.
- **SECURITY DEFINER writers** re-check the rule: `appeal_classification`,
  `appeal_penalty`.

#### Removed, banned and kept content in the read paths

| State | Hidden from | Mechanism |
|---|---|---|
| author `banned` | everyone, the author included: profile, posts, comments, messages, message requests; restored when the ban is overturned | `visibility.is_banned` inside `post_visible`, `comment_visible`, `message_visible`, `message_request_visible`; `profiles_select`; the banned caller fails `viewer_reads_app` and reads only `my_account_restriction()` |
| suspended author | nobody: their content stays visible | n/a |
| `removed_at` (an admin removed the text) | everyone, the author included | the same predicates |
| `deleted_by_owner_at` (kept under a legal hold) | everyone, the author included | the same predicates |
| media `removed` | everyone else sees no row; the uploader sees the row with no path ("the media was removed", `resolveUploaderMediaState`) | `media_select`, `media_url_permitted` (the uploader carve-out excludes `removed`), `isMediaRowVisible` |
| media `detached_at` | everyone, the uploader included | `media_items_attached` |
| media whose parent was removed or kept | everyone, the uploader included | `media_items_parent_live` (mirror of `parentGone`) |
| banned users in counts | not counted while banned; counts answer app readers only | `follower_count` and the other counts |

### 4c. Profile surfaces (Phase 5a, ADR 0026)

| Surface | How it is enforced |
|---|---|
| Profile header (`profile_card`) | One `visibility.profile_visible` predicate: missing, deleted, banned or blocked either way is a single `unavailable` state. Avatar through `profiles_visible` (`avatar_permitted`); a filtered photo renders exactly like no photo (legal #17). Numbers only (invariant #5); NULL for an unavailable profile. |
| Profile posts and grid | `posts` RLS plus `visibility.is_profile_post` (profile source, published, not removed, no Family Space audience, so the Family Space lift never reaches a profile). The grid shows only media the viewer may see (`media_items_visible`, not filtered). |
| Saved posts, people lists | The caller's own rows only (`post_saves`, `follows`); joined through `posts` RLS / `profiles_visible`. `my_follow_list` has no target parameter. |
| Gender and privacy columns | Column grants: another user's gender and privacy settings are not readable by clients; server rules read them as SECURITY DEFINER. |
| Avatar upload | `media_items` row with `profile_id` (insert trigger enqueues classification, invariant #8); others see the initial until it resolves. |

## 5. Defaults vs. rules — why the distinction is load-bearing

From the master spec's legal framing (§3.6): a default is legally and
ethically different from a restriction *only if* changing it is frictionless,
the change is framed neutrally, and the mechanism is identical for everyone.
Concretely, this means in code:

- The "hide content containing women" setting must be a single boolean per
  user, toggle-able from one screen, with no re-authentication beyond the
  standard dangerous-action double-confirm (see `06-settings-spec.md` §4.3.1).
- The onboarding screen that shows the assigned defaults (master spec §6.2.3)
  is **read-only by design** — this is intentional simplicity, not a
  loophole closure. Don't "fix" it by making it editable inline; the spec
  explains why it's deliberately deferred to the settings screen.
- Never write a code comment, variable name, or log message that frames this
  as "male restriction" / "female restriction." Use `contentFilterEnabled`,
  not `isRestrictedUser` or similar. This isn't just style — see master spec
  §3.6.2 on internal-documentation framing requirements.

## 6. Enforcement at every layer (the anti-leak checklist)

A visibility rule that exists in only one layer is a data leak. For every
new query, endpoint, or screen that touches classified media, confirm all
three:

1. **Database (Supabase/Postgres RLS)**: the row-level policy itself
   excludes content the viewer shouldn't be able to select, based on the
   viewer's `filterSettings` and the row's `classification` +
   `exposure`. This is the backstop — assume the API and UI layers will
   someday have a bug, and the database must still hold the line.
2. **Server/API**: never return raw classification-positive media URLs to a
   client whose settings would filter them — even if the UI "would have
   hidden it anyway." A filtered placeholder is served instead of the real
   media reference.
3. **UI**: renders the filtered placeholder state per
   `05-personal-area-spec.md` §2.6.3, and never caches/persists the
   underlying media reference client-side once filtered.

## 7. The classification confidence model

Three-tier probability model (full detail in
`docs/architecture/moderation-pipeline.md`, sourced from
`docs/product/07-moderation-spec.md` §2.1):

| Confidence band | Outcome |
|---|---|
| (pre-classification) | `unclassified` — withheld from all but the uploader |
| Low | Auto-approved, tagged `general` |
| Medium | Frozen, routed to human moderator, uploader sees "content under review" |
| High | Auto-tagged `contains_women`, filtered per viewer settings |

Thresholds are explicitly unset in the product spec pending real
performance data (`07-moderation-spec.md` §2.1 todo) — do not hardcode
specific percentages without flagging that they're placeholders pending the
product owner's sign-off.

## 8. Family Spaces — the deliberate exception

Inside a confirmed (mutual-consent, invite-accepted) Family Space, the
admin of that space controls content rules directly, and the `sex`-group
filter for members is lifted (master spec §4.1.3, §4.2); violence, religion
and addictions still apply (`content-categories.md` §4). This is **scoped to that space only** — a post created inside a
Family Space is never visible outside it (see exposure axis above), and a
user's filter settings still apply everywhere else they go. Do not let a
Family Space membership leak into global filter state.

## 9. Tagging and cross-references

Tagging another user in a post is subject to the same visibility rules as
any other content reference: a viewer only sees a tag if they'd otherwise be
permitted to see the tagged person, per their own filter settings
(`02-post-creation-spec.md` §3.6). Treat a tag exactly like an embedded
content reference, not as a separate visibility surface.

## 9. Per-group levels (ADR 0018)

Axis 2 now reads four `media_items.*_level` columns against the viewer's
`filter_settings.max_*_level`, after the lifecycle check in §3. The Family
Space lift in §8 applies to `sex` only. Rules and SQL mirror are listed in
`content-categories.md` §5.
