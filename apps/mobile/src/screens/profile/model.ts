import type { ListCursor, ProfileCard } from "@safeplace/api-client";
import { AVATAR_PRESETS, type AvatarPreset } from "@safeplace/visibility-policy";
import type { ProfileCounts } from "@safeplace/ui";
import type { FeedEntry } from "@/screens/feed/types";
import { profileCopy } from "./copy";

/**
 * View models and pure decisions of the personal-area / profile screens. No
 * visibility rule is made here: who is unavailable, whose photo is withheld
 * and who may be followed are the database's answers (profile_card,
 * my_follow_list), passed through unchanged.
 */

/** A resolved avatar: a signed photo url (or a dev `fixture:<scene>` url), else a preset index, else the initial. */
export interface AvatarVM {
  uri: string | null;
  preset: number | null;
}

export interface ProfileVM {
  id: string;
  name: string;
  bio: string;
  /** ISO `created_at`. */
  memberSince: string;
  avatar: AvatarVM;
  counts: ProfileCounts;
  isSelf: boolean;
  following: boolean;
  canFollow: boolean;
}

export interface PersonVM {
  userId: string;
  name: string;
  /** Fixtures only: my_follow_list returns no bio (see the slice report). */
  subtitle?: string;
  avatar: AvatarVM;
}

export interface TileVM {
  postId: string;
  uri: string;
}

export interface Paged<T> {
  items: T[];
  cursor: ListCursor | null;
}

export const presetIndex = (p: AvatarPreset | null): number | null => {
  const i = p ? AVATAR_PRESETS.indexOf(p) : -1;
  return i >= 0 ? i : null;
};

/**
 * The avatar a card or list row may show. A photo exists for this viewer only
 * when the database served its id unfiltered; `signedUrl` is null when signing
 * was refused. A withheld photo renders exactly like "no photo" (legal #17).
 */
export function avatarOf(
  row: { avatarMediaId: string | null; avatarFiltered: boolean; avatarPreset: AvatarPreset | null },
  signedUrl: string | null
): AvatarVM {
  const photo = row.avatarMediaId && !row.avatarFiltered ? signedUrl : null;
  return { uri: photo, preset: photo ? null : presetIndex(row.avatarPreset) };
}

/** Which avatar media id needs signing for this row (null: none may be shown). */
export const avatarMediaToSign = (row: { avatarMediaId: string | null; avatarFiltered: boolean }): string | null =>
  row.avatarMediaId && !row.avatarFiltered ? row.avatarMediaId : null;

export function toProfileVM(card: Extract<ProfileCard, { state: "visible" }>, signedAvatarUrl: string | null): ProfileVM {
  return {
    id: card.id,
    name: card.displayName,
    bio: card.bio ?? "",
    memberSince: card.memberSince,
    avatar: avatarOf(card, signedAvatarUrl),
    counts: { followers: card.followerCount, following: card.followingCount, groups: card.groupCount },
    isSelf: card.isSelf,
    following: card.viewerFollows,
    canFollow: card.canFollow,
  };
}

/**
 * Optimistic follow / unfollow on the header. The card is re-read after the
 * write, so `canFollow` here is only a placeholder until the database answers
 * (an unfollowed profile offers "follow" again; the insert policy still decides).
 */
export function applyFollow(vm: ProfileVM, follow: boolean): ProfileVM {
  if (vm.following === follow) return vm;
  return {
    ...vm,
    following: follow,
    canFollow: !follow,
    counts: { ...vm.counts, followers: Math.max(0, vm.counts.followers + (follow ? 1 : -1)) },
  };
}

/** "חבר מאז אוקטובר 2026" — month and year in the viewer's local time. */
export function memberSinceLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return profileCopy.about.memberSince(`${profileCopy.about.months[d.getMonth()]} ${d.getFullYear()}`);
}

/** First word of a display name ("כשנתנאל יפרסם…"). */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export type PostMenuKind =
  /** Your own post: save and link only, never report / mute / block yourself. */
  | { own: true; saved: boolean }
  | { own: false; saved: boolean; variant: "suggested" | "standard" };

/** Which "…" menu a post gets, for the given viewer. */
export function postMenuFor(entry: FeedEntry, viewerId: string): PostMenuKind {
  const saved = entry.item.stats?.viewerSaved ?? false;
  if (entry.item.authorId === viewerId) return { own: true, saved };
  return { own: false, saved, variant: entry.item.placement === "suggested" ? "suggested" : "standard" };
}
