# 0026 — Profile Read Paths and Column Privacy

## Status

Accepted (2026-11-30). Phase 5a, `docs/plans/phase-5a-personal-area.md` §3–§5.

## Context

Phase 5a ships the public profile, the personal area, saved posts and the people lists
(`05-personal-area-spec.md`). Three facts shaped the data tier:

- Until now any signed-in user could `select` every column of `public.profiles`: declared
  gender, default post exposure, who-can-follow, discoverability, online-status flags.
  Master spec §3.4 says gender is for internal mechanisms and the public profile is a
  separate choice; Eli decided (2026-11-23) that the profile never shows gender and that
  the API must not either (legal #5, proportional use).
- Invariant #5 (number without list): follower / following / group numbers are public,
  the lists are the owner's only.
- A profile can be blocked (either way), banned (Phase 8, ADR 0023) or deleted. 07 §7.2
  wants "this user is not available", and nobody should be able to tell a block from a
  ban.

## Decision

**Every profile surface reads through SQL functions that mirror `visibility-policy`,
and other users' gender and privacy columns are closed with column-level privileges.**

- `profiles`: authenticated may select only `id, display_name, bio, avatar_media_id,
  avatar_preset, created_at, account_status`, and update only the user-editable columns.
  The owner reads their full row through `public.my_profile()` (SECURITY DEFINER, own row
  only). `profiles_visible.gender` is the caller's own gender or NULL. Rules that need
  someone else's gender (follow suggestions, later search and messages) read it inside
  SECURITY DEFINER functions.
- One profile predicate, `visibility.profile_visible(target)` (mirror of
  `canViewProfile`): unavailable when missing, deleted, banned or blocked in either
  direction. The client renders a single "user unavailable" state for all of them.
- Read paths: `profile_card` (state + header + numbers), `profile_posts`
  (`isProfilePost`: profile source, published, not removed, no Family Space audience,
  then the normal `posts` RLS), `profile_grid` (only media the viewer may see),
  `saved_posts`, `my_follow_list` (no target parameter, so only one's own lists exist),
  `group_count` (others see public and private-visible groups only). Counts return NULL
  for a target the caller cannot see.
- `avatar_preset` (12 code-drawn presets, app assets, not user media) beside
  `avatar_media_id`; at most one is set. Replacing an avatar deletes the previous media
  row unless it is removed or held (ADR 0024).

## Alternatives considered

- **Leave the columns readable; the screen just doesn't show gender.** A UI-only rule is
  a data leak (invariant #2). Rejected.
- **Move gender and privacy settings to a separate owner-only table.** Cleaner in
  principle, but every reader of `profiles.gender` (signup trigger, suggestions, staff
  console, parity fixtures) would move with it. Column grants give the same guarantee
  with no schema move. Revisit if more owner-only columns accumulate.
- **Client-side composition from table queries.** Needs the columns open and spreads
  visibility logic into the app. Rejected (same as Phase 4's read paths, ADR 0013).
- **Distinct "blocked" and "banned" profile states.** Tells the viewer who blocked whom or
  that a moderation action happened. Rejected.

## Consequences

- Any new reader of another user's private profile columns must be SECURITY DEFINER and
  mirrored in `visibility-policy`; a SECURITY INVOKER function selecting them fails.
- The column restriction is exercised by the PGlite parity suite.
- Legal tracker: #5 (gender collection and use) and #16 (counts, now including groups)
  get engineering notes; both stay 🔴. This ADR is not a sign-off.
