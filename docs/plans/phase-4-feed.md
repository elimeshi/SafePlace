# Phase 4 — Feed, Compose, Single Post: implementation handoff

Written 2026-10-19 at the end of the planning session, for the cloud sessions that
implement this phase. Everything below was decided with Eli. Do not re-litigate it.
Anything not covered here is an open question, so ask Eli rather than guess
(CLAUDE.md §3, standing rule).

Branch: `phase-4-feed` (= Phase 3 tip `6a8dc34` + a tree-neutral merge of `origin/main`).

## 0. State at handoff

- Suite green uncached: `pnpm turbo run typecheck lint test --force` gave 23/23 tasks and
  330 tests passed, 3 skipped (the live api-client suite, which self-skips without
  `SUPABASE_TEST_*`).
- The classification pipeline end to end and `media_items_visible` withholding were
  confirmed hermetically (`packages/db-testing` worker-end-to-end, media-visibility
  parity, classification-lifecycle).
- Expo patches bumped (expo 54.0.37, expo-constants 18.0.14), and `expo-doctor` passes
  18/18.
- `main` was fast-forwarded to `b8460a3` and pushed (2026-10-19).
- **Hosted Supabase is migrated to 13/13** (Phase 1 + Phase 3), applied 2026-10-19 with
  Eli's approval. The DB is empty (no users yet). Phase 4 migrations get applied the same
  way once they're written (Eli approved): over the transaction-pooler URL in
  `apps/mobile/.env.local`, each file in its own transaction, recorded in
  `supabase_migrations.schema_migrations(version, name, statements)`.
- Still open, not blocking implementation:
  - To run the classification worker live, it needs the project's **service-role key**
    (Supabase dashboard → Project Settings → API) and an **Anthropic API key** in
    `services/moderation-pipeline/.env.local` (gitignored). Without them, uploaded
    photos stay "processing" forever on a real device. The worker is also not deployed
    anywhere yet (ADR 0009) and must be before the pilot.
  - The Android device run happens on Eli's PC **after** implementation.

## 1. Design: locked, pixel-exact

- **Source of truth:** `docs/design/phase-4-feed/feed-lab.html`, plus
  `docs/design/phase-4-feed/reference/*.png` (390×844, locked variants). Open the lab in
  a browser. `?bare=1&screen=<name>` renders one screen. Screen names: `feed scrolled
  menu why compose exposure composeGroup notice post share own empty error plusMenu
  report reportSent quote exposureGroups reply ownMenu commentMenu comingSoon skeleton
  expanded` (24 PNGs; `motion` is live-only).
- Eli: *"exactly how I want the result to look like, pixel by pixel"*. Implement in RN
  until the Expo-web render at a 390 viewport is indistinguishable from the reference
  PNG. Measurements, radii, colours, font sizes and spacing are all in the lab's CSS;
  read them from there, don't eyeball.
- **Locked choices:**
  - Bottom tabs: Home / Search / Profile. Search and Profile open a "coming soon"
    placeholder screen.
  - Soft cards: radius 24, shadow only, no border. **Superseded for posts 2026-11-28
    (Eli, Phase 5a):** posts are full width everywhere (feed-lab Q10; reference PNGs
    re-exported; see `docs/plans/phase-5a-personal-area.md` §1).
  - An active like is indigo `#2E3A8C`.
  - Space-card header: solid group colour.
  - Family Space card: brand gradient (cyan → indigo) with a house icon.
  - The "+" in the statuses rail is a gradient fill.
  - Feed ground is flat `#F3F5FC`. Compose is a white sheet.
  - Filtered-media placeholder: soft indigo panel with an eye icon.
- **Copy:**
  - Filtered placeholder: label `מדיה מסוננת לפי ההעדפות שלך` (existing `PostCard`
    default; keep its hint).
  - Hebrew masculine generic everywhere, never gendered by the user's declared gender.
  - Personal followers-only posts get a neutral source label `לעוקבים`.
  - Copy lives in per-feature `copy.ts` modules, never as literals in component logic
    (ADR 0007).
- Icons beyond the current 26 glyphs (link, send, mute, flag, user-x, help, globe,
  clock, thumbs-down, trash, refresh, wifi-off, family, chevron-up, arrow-right) are
  Lucide paths already written into the lab's `G` table. Port them into
  `packages/ui/src/content/Icon.glyphs.ts`.
- **Added 2026-10-19 (same lab, appended):** the "+" menu (`plusMenu`), the report
  sheet and the report-sent toast (`report`, `reportSent`, copy verbatim from
  `07-moderation` §3.2–3.4), the share-to-group quote post including the "original
  unavailable" state (`quote`), the space list in the exposure picker
  (`exposureGroups`), the comment box in reply mode (`reply`), the own-post menu
  (`ownMenu`), the comment menus (`commentMenu`), the "coming soon" tab placeholder
  (`comingSoon`), the loading skeleton (`skeleton`), and the strip expanded over the
  feed (`expanded`). The live motion demo is the `motion` cell in the interactive lab,
  and the timings are in the `expanded` caption: collapse = zones height→0 + fade
  260ms; strip in from −8px 200ms; ease (0.25,0.1,0.25,1); reduced motion = opacity
  only.
- **Mute semantics (shown in `commentMenu`):** muting a user hides their posts from your
  feed and their comments from you. It is silent and is not a block.
- Anything else not in the lab: mock it there first and get Eli's OK before building it.

## 2. Product decisions (all confirmed by Eli)

| # | Decision |
|---|---|
| Ranking | **Deferred to its own session** ("per-user, super smart niche detection"). For now the order is **random**, seeded once per feed visit so pages are stable (keyset on `md5(seed‖id), id`); pull-to-refresh draws a new seed. Spaces rail and follow suggestions are random too. Keep it behind one seam (a single SQL function plus the api-client call) that the ranking session replaces. Write no weights and no `feed_config`. |
| Signals | Explicit only: like, comment, save, share-to-group. **No time-on-post, no open or visit logging.** Add time-on-post to the backlog. |
| Likes | **Number only, never a list** (invariant #5 wins over `03` §4.1). The counter is not tappable. Same for comment likes. Backlog §G stays open. |
| Statuses | No table, no creation, no viewer. The rail shows only "+" with an empty hint. The "+" menu has `פוסט` live and `סטטוס` disabled with `בקרוב`. |
| Polls | Out of Phase 4. |
| Tagging | Out of Phase 4 (flow undecided; legal item #11; depends on the undefined `hideWomenAccounts`). |
| Suggested posts | Public personal posts from authors you don't follow. Not from groups: public-group posts stay members-only in RLS until Phase 5. At most 1 in 5, gated on `showSuggestedPosts`. No candidates from the follow graph or group co-membership, because the "why" text would leak edges (invariant #5). |
| Suggestions off-switch | The §7.1 toggle ("show only content from people and groups I follow") lives in the "why am I seeing this?" sheet until Settings ships (Phase 6). |
| "Less like this" | While ordering is random, it stops suggesting that author (same effect as "don't suggest"), but is stored as its own kind so the ranking session can treat it properly. |
| Follow suggestions | Authors whose posts you liked or commented on but don't follow, plus active public posters. Respects the target's `discoverable_in_search` and the viewer's `genderSeparationInSearch`, via a new `visibility-policy` rule. Rail is sticky at the bottom near the end of the feed and can be dismissed. |
| Sharing | External: copy link, public posts only, no media, no preview, opening it requires sign-in (legal item #13). Internal: share-to-group only. Creates a quote post (`posts.quoted_post_id`); media is never duplicated, and each viewer's filter still applies to the original. The `03` §5.3 table becomes a `visibility-policy` rule. Status and message rows show greyed `בקרוב`. |
| Uploader notice timing | **Classify while composing:** attaching media creates an author-only **draft** post and inserts the `media_items` row, so classification runs while the user types. Publish never waits. If the result arrives before Publish → inline notice (Confirm / Back / Appeal). If not → the notice appears afterwards on the author's own post (Understood / Remove media / Appeal). Abandoned drafts get purged by a function (unscheduled, like the score sweep). |
| Family Space posts | **Never in the main feed** (`01` §2.3.1). They show only in the spaces-rail cards (latest-post preview; the carve-out applies there) and on the single-post screen. |
| Compose entry | The feed "+" is the only live entry in Phase 4 (profile context). The group and Family Space contexts get built, with exposure locked (`02` §4.3), and are testable by route param; they're wired from group pages in Phase 5. |
| Defaults | 20 top-level comments, then "load more" (replies of loaded comments come in full). No post length cap; long posts fold behind "read more" in the feed. Your own posts appear in your feed, and a just-published post is pinned to the top locally for that session. Group-card, source-label and author taps go to placeholder routes until Phase 5. |
| Deferred | Post edit, comment edit/delete (backlog §F/§G), saved-posts screen (Phase 5), group-card long-press, next/previous post. |

## 2a. Multi-audience exposure (Eli, 2026-10-20)

The exposure picker is **multi-select** (lab screens `exposure`, `exposureGroups`).
This is a product change by Eli. `02-post-creation` §4.2 describes a single choice and
has not been edited, so record this in an ADR and flag the spec for a clarification
note.

- **Audiences:** public, my followers, any number of my groups, any number of my Family
  Spaces.
- **Rules:**
  - Public includes everyone, so ticking it clears the rest.
  - **A Family Space never mixes with a non-Family-Space audience.** Several Family
    Spaces together are fine. This is *pending Eli's confirmation*; it is what the lab
    shows.
  - From a group or Family Space entry point the audience stays **locked to that one
    space** (`02` §4.3). Multi-select applies only from the profile/feed entry.
  - The account default (`profiles.default_post_exposure`) stays single-valued; it seeds
    the picker.
- **Data:**
  - Replace `posts.exposure_kind / exposure_group_id / exposure_space_id` with
    `post_audiences(post_id, kind, group_id, space_id)`, at least one row per post.
  - Enforce the rules above with a trigger or constraint function: public is exclusive;
    a Family Space only mixes with other Family Spaces; you must be a member of every
    group or space you target.
  - Migrate existing rows. The hosted DB has none, but the PGlite seed does.
  - `source_*` stays as it is.
- **Visibility:**
  - A post is visible if the viewer satisfies **any** of its audiences (OR), and there
    is no block.
  - In `visibility-policy`, `ContentExposure` becomes a non-empty list and
    `viewerSatisfiesExposure` takes the list. Mirror this in
    `visibility.post_visible(...)` and in the parity suite. Add test cases for
    multi-group posts where the viewer is in one group, in none, or in all.
  - The Family Space carve-out applies when the viewer belongs to one of the post's
    Family Space audiences. That's safe only because Family Spaces don't mix.
- **Source label in the feed:**
  - From a group or Family Space entry → that space (unchanged).
  - Profile posts → if public, `פוסט ציבורי`. Otherwise, the first of the post's group
    audiences the viewer belongs to (group colour and icon); else `לעוקבים`.
  - The author sees the first audience they picked.
- **Sharing (`03` §5.3) with sets:**
  - Share to group G is allowed iff the post is public, or G is one of its audiences, or
    every group audience is a public group.
  - Never for a post with a Family Space audience.
  - Copy link only for public posts.
- `exposureToColumns` / `createPost` in `api-client` change to write audience rows.

## 3. Data tier (one or two migrations, `20261019xxxxxx_*`)

Every table gets RLS in the same migration, indexes on its read-path columns, a PGlite
parity test in `packages/db-testing`, and its rule mirrored in `packages/visibility-policy`
with tests.

- `post_likes(post_id, user_id, created_at)`, PK on both. SELECT only your own rows.
  INSERT only if the post is visible to you (an EXISTS against `posts`, so RLS is
  inherited) and published. DELETE only your own.
- `comment_likes(comment_id, user_id, created_at)`, same rules.
- `post_saves(post_id, user_id, created_at)`, rows visible only to their owner.
- `user_mutes(muter_id, muted_id, created_at)`, rows visible only to their owner. A mute
  only removes that author from your feed; it is not a block.
- `suggestion_feedback(viewer_id, target_user_id, kind ∈ {less_like_this, dont_suggest},
  created_at)`, rows visible only to their owner.
- `posts.status ∈ {draft, published}` (default `published`) plus `published_at`. Drafts
  are visible only to their author (fold this into the posts SELECT predicate). Feed,
  comments and likes all require `published`. Add `purge_abandoned_drafts(interval)`.
- `posts.quoted_post_id` (`on delete set null`), plus an insert check through
  `visibility.can_share_internally`.
- `comments.reply_to_user_id`, plus a trigger: the parent must be on the same post, and
  a reply to a reply is re-parented onto the level-1 root with `reply_to_user_id` set
  (`03` §3.1, two levels, no third).
- **RLS gaps to fix:**
  - `posts_update_own` lets an author widen a post's audience or move it into a group
    they're not in. Lock the exposure/source columns once published, re-check
    membership, and allow no published→draft transition.
  - Add a source↔exposure consistency check (source group ⇒ exposure is that same
    group; same for Family Space).
- **Counts (number without list):**
  - One batched `post_stats(post_ids uuid[])` returning like count, comment count,
    viewer_liked and viewer_saved. It's SECURITY DEFINER, so it must filter ids through
    a SQL `visibility.post_visible(...)` predicate.
  - Rewrite `posts_select_exposure` to call that same predicate, so there's one source
    in SQL.
  - Comment counts exclude blocked authors, exactly as `comments_select_via_post` does.
- **New `visibility-policy` rules (each with tests and SQL parity):**
  - `canViewPost`: exposure, blocks, drafts.
  - `canViewComment`
  - `postFeedPlacement` → `followed | suggested | none` (Family Space → none; muted →
    none; suggested only if public, personal, not followed, not muted, not
    dont_suggest/less_like_this, and `showSuggestedPosts`).
  - `canSharePostInternally(post, targetGroup)`
  - `canCopyExternalLink`
  - `canSuggestUserToFollow`: composes `canDiscoverUserInSearch` plus the target's
    `discoverable_in_search`.
- Feed read path: one SECURITY INVOKER function (RLS decides visibility), with media
  resolved through `media_items_visible`. A filtered viewer gets
  `storage_path = null, is_filtered = true` and never a path.
- **Parity matrix for the feed:** filtered viewer, unfiltered viewer, author, blocked
  pair, group member vs non-member, Family Space member (excluded from the feed;
  carve-out in the rail card and single post), drafts, muted author, suggestions on/off.

## 4. Order of work

1. Data tier + policy rules + parity tests (above). Then run `/visibility-audit` on
   every read path.
2. ADRs via `/new-adr`:
   - random feed ordering and the ranking seam (pagination by seeded keyset)
   - explicit-only interaction signals
   - classify-while-composing drafts
   - likes are number-only

   Update `visibility-model.md` §4 if a surface changes, and `data-model.md`.
3. api-client:
   - feed page, spaces rail, follow suggestions
   - comments (two-level, paginated)
   - like / save / share / mute / suggestion feedback
   - compose: draft → attach → poll classification via `resolveUploaderMediaViews` →
     publish
   - copy link (`expo-clipboard`) and media picker (`expo-image-picker`). Both are in
     Expo Go SDK 54; re-run `expo-doctor` after adding them.
4. UI kit:
   - restyle `PostCard`, `SourceLabel`, `InteractionBar`, `Avatar` to the lab
   - new pieces: statuses rail, space card, collapsed strip, follow rail, bottom tabs,
     bottom sheet + row, exposure chip, state strip, comment bubble, comment box, empty
     state
   - pure-function style tests in the existing shape
   - extend `/gallery` with RTL and motion on/off
5. Screens via `/new-screen`:
   - feed: 4 zones, collapse-on-scroll (`01` §6), sticky dismissible follow rail,
     reduced-motion respected
   - compose: run `/wire-moderation` and report its 5 checkpoints
   - single post: comment media also goes through `/wire-moderation`
6. Verify:
   - `pnpm typecheck && pnpm lint && pnpm test` from the root, output quoted
   - pixel comparison against `docs/design/phase-4-feed/reference/*.png` on Expo web at
     390 wide. In the cloud use Playwright/Chromium mobile emulation; on Eli's PC, Edge
     headless with `--force-prefers-reduced-motion`.
   - then hand back for the Android device run

## 5. Legal 🔴 on these surfaces (doesn't block development; flag before production)

#7 LLM scanning (now also of draft media), #10 location tag, #12 comment media, #13 the
external link, #16 public counts. See `docs/legal/legal-tracker.md`.

## Progress log

### 2026-10-20 — steps 1–5 built; verification partly done

- Done: data tier, ADRs 0013–0017, api-client, UI kit and gallery, feed, compose and single-post screens. Pixel diffs vs the lab render are at or under about 0.15% on 22 of 24 scenes (`own` 0.61%, `reportSent` toast region 0.39%).
- Verification: `pnpm turbo run typecheck lint test --force` gave 23/23 tasks successful. Tests: visibility-policy 92, db-testing 263, ui 143, mobile 71, api-client 39 (3 skipped), moderation-pipeline 83, design-tokens 11. `npx expo-doctor` in apps/mobile: 18/18.
- Hosted DB: migrations `20261020120000`, `20261020120100`, `20261020130000`, `20261020130100` applied, each in its own transaction and recorded in `supabase_migrations.schema_migrations` (13 -> 17). pg_cron must still be enabled on the hosted project for the draft purge schedule.
- Open for Eli: Family Space never mixes with non-family audiences (pending); share-rule reading in ADR 0017; the not-in-lab items listed in the agents' reports; copy-link base URL (legal #13); the two lab quirks (statuses "+" caption, after-publish notice card).
- 🔴 legal items touched: #7, #12, #13, #16.
- Next: `/visibility-audit` pass on read paths, fix the `own`/`reportSent` residuals, final summary, then the Android device run on Eli's PC.

### 2026-10-21 — audit, fixes, pixel residuals; FINAL SUMMARY

**Verification (forced, uncached):** `pnpm turbo run typecheck lint test --force` -> `Tasks: 23 successful, 23 total`. Tests: visibility-policy 92, db-testing 270, ui 144, mobile 71, api-client 40 (3 live skipped), moderation-pipeline 83, design-tokens 11. `npx expo-doctor` (apps/mobile): 18/18.

**Pixel:** all 24 scenes vs the lab render on Expo web 390x844 are at or under 0.142% (`own` 0.086%, `reportSent` 0.140%). Cause of the old residuals: unitless line-heights are truncated to 1/64px by Chromium; `lh()` in packages/ui now floors the same way. The lab itself differs from the reference PNGs by 0.3-3.2% (anti-aliasing), so the lab render is the baseline. Compare tool: `scripts/pixel-compare` (README's "known residuals" note is now stale).

**Built:** data tier (post_audiences multi-audience, drafts, likes/saves/mutes/suggestion feedback, feed_page / spaces_rail / follow_suggestions / post_stats / comment_stats / family_space_member_count, draft purge via pg_cron + orphaned-object sweep), 9 new visibility-policy rules with SQL mirrors and PGlite parity, ADRs 0013-0017, api-client, UI kit + gallery, and the feed, compose and single-post screens.

**Visibility audit** (all five checklist points per path): passed, with 4 confirmed issues fixed in `20261021100000_audit_fixes.sql`: media storage_path ownership + unique index + orphan-queue guard (a user could get another user's object deleted), own Family Space post pinned in the main feed (now `own_recent_posts`), anon execute on SECURITY DEFINER functions, client-set `published_at`. Left open: comment submit is two-step (comment can exist without its media if the media insert fails; not a leak).

**Open questions for Eli:**
1. Family Space never mixes with non-family audiences (pending; one function `isAudienceSetValid`, one SQL function).
2. Share rule: code requires every audience to be a public group and at least one; plan text says "every group audience is a public group" (ADR 0017).
3. Mute also hides the muted user's comments and drops them from comment counts (plan said blocked only).
4. Suggested-post "1 in 5" is a random inclusion rate, not an exact cap.
5. Lab quirks replicated on purpose: statuses "+" caption sizing; after-publish notice rendered as a card. Confirm intended.
6. Not in the lab (built minimally, copy in copy.ts, need a lab mock + OK): read-more label, filtered space card, standard post menu, exposure picker empty/Family Space copy and disabled-row hints, Profile tab and group/author placeholder copy, comment-menu trigger (long-press), toasts (copy link, shared, appeal sent), share target picker, comment-image preview strip, compose place-name row, loading/error states for compose and post, closing compose with typed text discards without confirm, one image per post, first media only shown.
7. `like_count` includes likes from blocked users (comment counts exclude blocked/muted). Product call.
8. Follow rail has no bio/follower count; avatars show initials (avatar resolution is a separate surface).
9. Real web base URL for copy-link (`EXPO_PUBLIC_WEB_BASE_URL`; post screen falls back to a placeholder).

**Resolved by Eli 2026-10-20:** unanswered notice + Publish = Confirm (keep media, no appeal); notice has Cancel (remove media) / Confirm (keep) / Appeal (keep + appeal); family_space_member_count added; abandoned drafts cleaned automatically.

**🔴 legal items touched:** #7 (LLM scanning incl. draft media), #12 (comment media), #13 (external link), #16 (public counts). Not cleared for production.

**Migrations:** applied to hosted (Eli-approved) and recorded in schema_migrations: 20261020120000, 20261020120100, 20261020130000, 20261020130100, 20261021100000 (hosted count 13 -> 18). Pending: none. Still to do on hosted: enable pg_cron (the schedule block is guarded and only notices if absent), deploy the classification worker (ADR 0009; needs service-role + Anthropic keys). Not run live: pg_cron schedule, Storage removal, comment/compose classification against the real worker (stub provider returns "uncertain" locally -> pending_review).

**Ready for Android device run on Eli's PC.**
