# 0027 — Block Side Effects

## Status

Accepted (2026-11-30). Phase 5a.

## Context

07 §7 defines a personal block as mutual invisibility: neither side sees the other's
content, follows, comments or messages; the blocked user's profile looks unavailable
(§7.2). Unblocking needs no consent from the other side (§7.4). The database already
enforces the invisibility (`visibility.is_blocked_with` in the posts, comments, media and
profiles policies, since Phase 1). Two questions were open: what happens to follows that
exist at the moment of the block, and how a blocker can list people whose profiles they
can no longer read.

## Decision

- **Blocking deletes follows in both directions, and unblocking does not restore them**
  (Eli, 2026-11-23). A trigger on `blocks` insert removes `(blocker → blocked)` and
  `(blocked → blocker)`. Both follower numbers drop by one; the blocked user is not told.
- **Follow insert goes through `visibility.can_follow(target)`:** not self, not already
  following, target profile visible, and the target accepts followers (`who_can_follow =
  'everyone'`). Approval-only accounts cannot be followed until Phase 7 builds follow
  requests.
- **`public.my_blocked_users()`** (SECURITY DEFINER, own rows) returns name, preset or
  initial (never the photo) and the block date, for the block list in Settings → Privacy.
- Block is offered from the post, comment and profile menus with 07 §7.3's confirm copy.

## Alternatives considered

- **Freeze follows and revive them on unblock.** Keeps counts including someone the user
  chose to cut off, and quietly re-creates a relationship. Rejected by Eli.
- **Delete, then restore on unblock.** Needs a shadow table of removed edges and makes
  unblocking a social action the other side did not choose. Rejected.
- **Let the client delete the follows.** Two writes that can half-fail; the trigger keeps
  it atomic.

## Consequences

- Counts change at block time; a user can notice a follower count drop, which is
  inherent to any block.
- Unblocking is cheap and has no hidden effects.
- No legal tracker item changes.
