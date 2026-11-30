import {
  appealClassification,
  blockUser,
  buildViewerContext,
  follow,
  getCopyLink,
  getMyFollowList,
  getProfileCard,
  getProfileGrid,
  getProfilePosts,
  getSavedPosts,
  getSignedMediaUrl,
  likePost,
  muteUser,
  removeMedia,
  reportContent,
  resolveMediaUrls,
  savePost,
  unfollow,
  unlikePost,
  unsavePost,
  type FeedItem,
  type FollowListKind,
  type ListCursor,
  type PostItem,
  type SupabaseClient,
} from "@safeplace/api-client";
import type { Viewer } from "@safeplace/visibility-policy";
import { hydrateEntries } from "@/screens/feed/api";
import { REPORT_CATEGORY_ORDER } from "@/screens/feed/copy";
import type { FeedEntry } from "@/screens/feed/types";
import { avatarMediaToSign, avatarOf, toProfileVM, type Paged, type PersonVM, type ProfileVM, type TileVM } from "./model";

/**
 * The data seam of the personal area, people lists, saved posts and public
 * profiles. Production is built on @safeplace/api-client, where the database
 * makes every visibility decision (profile_card's `unavailable`, withheld
 * avatars, profile_posts / profile_grid / saved_posts / my_follow_list);
 * the screens render what they are handed.
 */
export interface PersonalApi {
  viewer: Viewer;
  /** null: the profile is unavailable (blocked either way, banned, deleted, unknown — one identical state). */
  card(targetId: string): Promise<ProfileVM | null>;
  posts(targetId: string, cursor: ListCursor | null): Promise<Paged<FeedEntry>>;
  grid(targetId: string, cursor: ListCursor | null): Promise<Paged<TileVM>>;
  /** The caller's own lists only (invariant #5): there is no target parameter. */
  people(kind: FollowListKind, cursor: ListCursor | null): Promise<Paged<PersonVM>>;
  saved(cursor: ListCursor | null): Promise<Paged<FeedEntry>>;
  savedCount(): Promise<number>;
  follow(targetId: string): Promise<void>;
  unfollow(targetId: string): Promise<void>;
  block(targetId: string): Promise<void>;
  reportUser(targetId: string, categoryIndex: number, details: string): Promise<void>;
  setLiked(postId: string, liked: boolean): Promise<void>;
  setSaved(postId: string, saved: boolean): Promise<void>;
  mute(authorId: string): Promise<void>;
  reportPost(postId: string, categoryIndex: number, details: string): Promise<void>;
  copyLinkFor(item: PostItem): string | null;
  /** The viewer's own media (uploader notice): remove it, or appeal its classification. */
  removeMedia(mediaId: string): Promise<void>;
  appeal(mediaId: string): Promise<void>;
}

async function signAvatar(supabase: SupabaseClient, mediaId: string | null): Promise<string | null> {
  if (!mediaId) return null;
  try {
    return (await getSignedMediaUrl(supabase, mediaId)).url;
  } catch {
    // Not served or not signable: the initial / preset, never an error.
    return null;
  }
}

const asFeedItems = (items: PostItem[]): FeedItem[] => items.map((p) => ({ ...p, placement: "followed", sortKey: p.id }));

export async function createPersonalApi(supabase: SupabaseClient, userId: string, linkBaseUrl: string): Promise<PersonalApi> {
  const viewer = await buildViewerContext(supabase, userId);
  const report = (targetType: "user" | "post", targetId: string, categoryIndex: number, details: string) =>
    reportContent(supabase, {
      reporterId: userId,
      targetType,
      targetId,
      category: REPORT_CATEGORY_ORDER[categoryIndex] ?? "other",
      explanation: details.trim() || null,
    });

  return {
    viewer,
    async card(targetId) {
      const card = await getProfileCard(supabase, targetId);
      if (card.state !== "visible") return null;
      return toProfileVM(card, await signAvatar(supabase, avatarMediaToSign(card)));
    },
    async posts(targetId, cursor) {
      const page = await getProfilePosts(supabase, targetId, cursor);
      return { items: await hydrateEntries(supabase, viewer, asFeedItems(page.items)), cursor: page.nextCursor };
    },
    async grid(targetId, cursor) {
      const page = await getProfileGrid(supabase, targetId, cursor);
      const signed = await resolveMediaUrls(
        supabase,
        page.items.map((t) => ({ id: t.mediaId, classification: "general", levels: null, filtered: false, redacted: false, storagePath: t.storagePath, url: null }))
      );
      const items = page.items.flatMap((t, i) => {
        const uri = signed[i]?.url;
        return uri ? [{ postId: t.postId, uri }] : [];
      });
      return { items, cursor: page.nextCursor };
    },
    async people(kind, cursor) {
      const page = await getMyFollowList(supabase, kind, cursor);
      const urls = await Promise.all(page.items.map((p) => signAvatar(supabase, avatarMediaToSign(p))));
      return {
        items: page.items.map((p, i) => ({ userId: p.userId, name: p.displayName, avatar: avatarOf(p, urls[i] ?? null) })),
        cursor: page.nextCursor,
      };
    },
    async saved(cursor) {
      const page = await getSavedPosts(supabase, cursor);
      return { items: await hydrateEntries(supabase, viewer, asFeedItems(page.items)), cursor: page.nextCursor };
    },
    async savedCount() {
      // shortcut: counts the caller's own save rows, so a save whose post became invisible still counts until
      // saved_posts drops it; upgrade to a count from saved_posts if the number must match the list exactly.
      const { count, error } = await supabase.from("post_saves").select("post_id", { count: "exact", head: true }).eq("user_id", userId);
      if (error) throw new Error(`savedCount: ${error.message}`);
      return count ?? 0;
    },
    follow: (targetId) => follow(supabase, userId, targetId),
    unfollow: (targetId) => unfollow(supabase, userId, targetId),
    block: (targetId) => blockUser(supabase, userId, targetId),
    reportUser: (targetId, categoryIndex, details) => report("user", targetId, categoryIndex, details),
    setLiked: (postId, liked) => (liked ? likePost(supabase, userId, postId) : unlikePost(supabase, userId, postId)),
    setSaved: (postId, saved) => (saved ? savePost(supabase, userId, postId) : unsavePost(supabase, userId, postId)),
    mute: (authorId) => muteUser(supabase, userId, authorId),
    reportPost: (postId, categoryIndex, details) => report("post", postId, categoryIndex, details),
    copyLinkFor: (item) => getCopyLink(viewer, item, linkBaseUrl),
    removeMedia: (mediaId) => removeMedia(supabase, mediaId),
    async appeal(mediaId) {
      await appealClassification(supabase, mediaId);
    },
  };
}
