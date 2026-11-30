import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AvatarPreset,
  ContentAudience,
  DiscoverableInSearch,
  Gender,
  WhoCanFollow,
} from "@safeplace/visibility-policy";
import { toPostItems, type PostItem } from "./feed";

/** profiles.default_post_exposure (the exposure_kind enum). */
export type ExposureKind = ContentAudience["kind"];

/**
 * Profile read paths (Phase 5a plan §4.3, §6). Every visibility decision is
 * the database's: profile_card answers "unavailable" for a missing, deleted,
 * banned or blocked (either way) profile alike, and the post / grid paths
 * return only what RLS and media_items_visible admit.
 */

/** Keyset cursor for every newest-first list: the last row's timestamp and id. */
export interface ListCursor {
  at: string;
  id: string;
}

export interface Page<T> {
  items: T[];
  /** null when the list is exhausted. */
  nextCursor: ListCursor | null;
}

export function nextCursorOf<T>(items: T[], limit: number, key: (item: T) => ListCursor): ListCursor | null {
  const last = items[items.length - 1];
  return last && items.length >= limit ? key(last) : null;
}

export type ProfileCard =
  | { state: "unavailable" }
  | {
      state: "visible";
      id: string;
      displayName: string;
      bio: string | null;
      memberSince: string;
      /** null: no photo, or withheld from this viewer (render the initial or the preset). */
      avatarMediaId: string | null;
      avatarFiltered: boolean;
      avatarPreset: AvatarPreset | null;
      followerCount: number;
      followingCount: number;
      groupCount: number;
      isSelf: boolean;
      viewerFollows: boolean;
      canFollow: boolean;
    };

interface CardRow {
  state: "visible" | "unavailable";
  id: string;
  display_name: string;
  bio: string | null;
  member_since: string;
  avatar_media_id: string | null;
  avatar_filtered: boolean;
  avatar_preset: AvatarPreset | null;
  follower_count: number;
  following_count: number;
  group_count: number;
  is_self: boolean;
  viewer_follows: boolean;
  can_follow: boolean;
}

export async function getProfileCard(supabase: SupabaseClient, targetId: string): Promise<ProfileCard> {
  const { data, error } = await supabase.rpc("profile_card", { p_target: targetId });
  if (error) throw new Error(`getProfileCard: ${error.message}`);
  const r = ((data ?? []) as CardRow[])[0];
  if (!r || r.state !== "visible") return { state: "unavailable" };
  return {
    state: "visible",
    id: r.id,
    displayName: r.display_name,
    bio: r.bio,
    memberSince: r.member_since,
    avatarMediaId: r.avatar_media_id,
    avatarFiltered: r.avatar_filtered,
    avatarPreset: r.avatar_preset,
    followerCount: r.follower_count,
    followingCount: r.following_count,
    groupCount: r.group_count,
    isSelf: r.is_self,
    viewerFollows: r.viewer_follows,
    canFollow: r.can_follow,
  };
}

/** The posts tab: the target's profile posts the caller may see, newest first, in the feed's PostItem shape. */
export async function getProfilePosts(
  supabase: SupabaseClient,
  targetId: string,
  cursor: ListCursor | null = null,
  limit = 20
): Promise<Page<PostItem>> {
  const { data, error } = await supabase.rpc("profile_posts", {
    p_target: targetId,
    p_before: cursor?.at ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: limit,
  });
  if (error) throw new Error(`getProfilePosts: ${error.message}`);
  const items = await toPostItems(supabase, data);
  return { items, nextCursor: nextCursorOf(items, Math.min(limit, 50), (p) => ({ at: p.publishedAt as string, id: p.id })) };
}

export interface GridTile {
  postId: string;
  mediaId: string;
  /** Sign with getSignedMediaUrl / resolveMediaUrls; the database served it, so it is viewable. */
  storagePath: string;
  publishedAt: string;
}

/** The grid tab: one tile per post with at least one media item the caller may see. */
export async function getProfileGrid(
  supabase: SupabaseClient,
  targetId: string,
  cursor: ListCursor | null = null,
  limit = 30
): Promise<Page<GridTile>> {
  const { data, error } = await supabase.rpc("profile_grid", {
    p_target: targetId,
    p_before: cursor?.at ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: limit,
  });
  if (error) throw new Error(`getProfileGrid: ${error.message}`);
  const items = ((data ?? []) as Array<{ post_id: string; media_id: string; storage_path: string; published_at: string }>).map((r) => ({
    postId: r.post_id,
    mediaId: r.media_id,
    storagePath: r.storage_path,
    publishedAt: r.published_at,
  }));
  return { items, nextCursor: nextCursorOf(items, Math.min(limit, 60), (t) => ({ at: t.publishedAt, id: t.postId })) };
}

export interface MyProfile {
  id: string;
  displayName: string;
  bio: string | null;
  avatarMediaId: string | null;
  avatarPreset: AvatarPreset | null;
  gender: Gender;
  defaultPostExposure: ExposureKind;
  whoCanFollow: WhoCanFollow;
  discoverableInSearch: DiscoverableInSearch;
  accountStatus: string;
  suspendedUntil: string | null;
  createdAt: string;
}

interface MyProfileRow {
  id: string;
  display_name: string;
  bio: string | null;
  avatar_media_id: string | null;
  avatar_preset: AvatarPreset | null;
  gender: Gender;
  default_post_exposure: ExposureKind;
  who_can_follow: WhoCanFollow;
  discoverable_in_search: DiscoverableInSearch;
  account_status: string;
  suspended_until: string | null;
  created_at: string;
}

/** The caller's own profile, gender and privacy settings included (other users' are not readable). Null for a banned session. */
export async function getMyProfile(supabase: SupabaseClient): Promise<MyProfile | null> {
  const { data, error } = await supabase.rpc("my_profile");
  if (error) throw new Error(`getMyProfile: ${error.message}`);
  const r = ((data ?? []) as MyProfileRow[])[0];
  if (!r) return null;
  return {
    id: r.id,
    displayName: r.display_name,
    bio: r.bio,
    avatarMediaId: r.avatar_media_id,
    avatarPreset: r.avatar_preset,
    gender: r.gender,
    defaultPostExposure: r.default_post_exposure,
    whoCanFollow: r.who_can_follow,
    discoverableInSearch: r.discoverable_in_search,
    accountStatus: r.account_status,
    suspendedUntil: r.suspended_until,
    createdAt: r.created_at,
  };
}

/** Write the caller's own profile row. Guard refusals keep their message ("account restricted: …") for the blocked sheet. */
export async function updateOwnProfile(
  supabase: SupabaseClient,
  fn: string,
  userId: string,
  patch: Record<string, unknown>
): Promise<void> {
  const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (Object.keys(defined).length === 0) return;
  const { error } = await supabase.from("profiles").update(defined).eq("id", userId);
  if (error) throw new Error(`${fn}: ${error.message}`);
}

/** Name 2–30 characters, bio up to 300 (database checks). */
export const updateProfile = (supabase: SupabaseClient, userId: string, patch: { displayName?: string; bio?: string | null }) =>
  updateOwnProfile(supabase, "updateProfile", userId, { display_name: patch.displayName, bio: patch.bio });

export const updatePrivacy = (
  supabase: SupabaseClient,
  userId: string,
  patch: { defaultPostExposure?: ExposureKind; whoCanFollow?: WhoCanFollow; discoverableInSearch?: DiscoverableInSearch }
) =>
  updateOwnProfile(supabase, "updatePrivacy", userId, {
    default_post_exposure: patch.defaultPostExposure,
    who_can_follow: patch.whoCanFollow,
    discoverable_in_search: patch.discoverableInSearch,
  });
