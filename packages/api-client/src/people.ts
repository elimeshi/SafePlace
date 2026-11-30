import type { SupabaseClient } from "@supabase/supabase-js";
import type { AvatarPreset } from "@safeplace/visibility-policy";
import { toPostItems, type PostItem } from "./feed";
import { nextCursorOf, type ListCursor, type Page } from "./profile";

/**
 * Saved posts and the caller's own people lists (Phase 5a plan §2 decision 2).
 * A follow list exists only for its owner (invariant #5): the SQL function
 * takes no target, so there is no way to ask for anyone else's.
 */

export interface SavedPost extends PostItem {
  savedAt: string;
}

/** Newest saved first; a saved post that became invisible is dropped by the database. */
export async function getSavedPosts(
  supabase: SupabaseClient,
  cursor: ListCursor | null = null,
  limit = 20
): Promise<Page<SavedPost>> {
  const { data, error } = await supabase.rpc("saved_posts", {
    p_before: cursor?.at ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: limit,
  });
  if (error) throw new Error(`getSavedPosts: ${error.message}`);
  const rows = (data ?? []) as Array<{ id: string; saved_at: string }>;
  const savedAt = new Map(rows.map((r) => [r.id, r.saved_at]));
  const items = (await toPostItems(supabase, rows)).map((p) => ({ ...p, savedAt: savedAt.get(p.id) as string }));
  return { items, nextCursor: nextCursorOf(items, Math.min(limit, 50), (p) => ({ at: p.savedAt, id: p.id })) };
}

export type FollowListKind = "following" | "followers";

export interface Person {
  userId: string;
  displayName: string;
  bio: string | null;
  /** null: no photo, or withheld from the caller. */
  avatarMediaId: string | null;
  avatarFiltered: boolean;
  avatarPreset: AvatarPreset | null;
  followedAt: string;
}

export async function getMyFollowList(
  supabase: SupabaseClient,
  kind: FollowListKind,
  cursor: ListCursor | null = null,
  limit = 30
): Promise<Page<Person>> {
  const { data, error } = await supabase.rpc("my_follow_list", {
    p_kind: kind,
    p_before: cursor?.at ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: limit,
  });
  if (error) throw new Error(`getMyFollowList: ${error.message}`);
  const items = (
    (data ?? []) as Array<{
      user_id: string;
      display_name: string;
      bio: string | null;
      avatar_media_id: string | null;
      avatar_filtered: boolean;
      avatar_preset: AvatarPreset | null;
      followed_at: string;
    }>
  ).map((r) => ({
    userId: r.user_id,
    displayName: r.display_name,
    bio: r.bio,
    avatarMediaId: r.avatar_media_id,
    avatarFiltered: r.avatar_filtered,
    avatarPreset: r.avatar_preset,
    followedAt: r.followed_at,
  }));
  return { items, nextCursor: nextCursorOf(items, Math.min(limit, 100), (p) => ({ at: p.followedAt, id: p.userId })) };
}

/**
 * Follow. The database refuses (row-level security) when canFollow is false:
 * self, already following, an unavailable profile, or an approval-only account.
 */
export async function follow(supabase: SupabaseClient, userId: string, targetId: string): Promise<void> {
  const { error } = await supabase.from("follows").insert({ follower_id: userId, followed_id: targetId });
  if (error) throw new Error(`follow: ${error.message}`);
}

export async function unfollow(supabase: SupabaseClient, userId: string, targetId: string): Promise<void> {
  const { error } = await supabase.from("follows").delete().eq("follower_id", userId).eq("followed_id", targetId);
  if (error) throw new Error(`unfollow: ${error.message}`);
}

/** The personal-area saved number: only saves whose post the caller can still see (matches getSavedPosts). */
export async function getSavedCount(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.rpc("my_saved_count");
  if (error) throw new Error(`getSavedCount: ${error.message}`);
  return Number(data ?? 0);
}
