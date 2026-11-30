import type { SupabaseClient } from "@supabase/supabase-js";
import type { AvatarPreset } from "@safeplace/visibility-policy";
import { nextCursorOf, type ListCursor, type Page } from "./profile";

/**
 * Blocks (07 §7.3–7.4; Phase 5a decision 13). Blocking deletes follows in both
 * directions (database trigger); unblocking restores none. Mutual
 * invisibility is enforced by the database on every read path.
 */

const UNIQUE_VIOLATION = "23505";

export async function blockUser(supabase: SupabaseClient, userId: string, targetId: string): Promise<void> {
  const { error } = await supabase.from("blocks").insert({ blocker_id: userId, blocked_id: targetId });
  // Idempotent: blocking twice is not an error.
  if (error && error.code !== UNIQUE_VIOLATION) throw new Error(`blockUser: ${error.message}`);
}

export async function unblockUser(supabase: SupabaseClient, userId: string, targetId: string): Promise<void> {
  const { error } = await supabase.from("blocks").delete().eq("blocker_id", userId).eq("blocked_id", targetId);
  if (error) throw new Error(`unblockUser: ${error.message}`);
}

export interface BlockedUser {
  userId: string;
  displayName: string;
  /** Never a photo: the block list shows the initial or the preset only. */
  avatarPreset: AvatarPreset | null;
  blockedAt: string;
}

/** The caller's block list, newest first (the only way to list people the caller blocked: RLS hides their profiles). */
export async function getMyBlockedUsers(
  supabase: SupabaseClient,
  cursor: ListCursor | null = null,
  limit = 30
): Promise<Page<BlockedUser>> {
  const { data, error } = await supabase.rpc("my_blocked_users", {
    p_cursor: cursor?.at ?? null,
    p_cursor_id: cursor?.id ?? null,
    p_limit: limit,
  });
  if (error) throw new Error(`getMyBlockedUsers: ${error.message}`);
  const items = (
    (data ?? []) as Array<{ blocked_id: string; display_name: string; avatar_preset: AvatarPreset | null; blocked_at: string }>
  ).map((r) => ({ userId: r.blocked_id, displayName: r.display_name, avatarPreset: r.avatar_preset, blockedAt: r.blocked_at }));
  return { items, nextCursor: nextCursorOf(items, Math.min(limit, 100), (b) => ({ at: b.blockedAt, id: b.userId })) };
}
