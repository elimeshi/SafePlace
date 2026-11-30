import type {
  AccountState,
  CommentContext,
  ContentAudience,
  ContentExposure,
  ContentGroup,
  ContentLevels,
  DiscoverableInSearch,
  FeedPlacement,
  FilterSettings,
  Gender,
  GroupVisibility,
  MediaClassification,
  MediaItemContext,
  PostContext,
  ProfileTarget,
  AvatarPreset,
  Viewer,
  WhoCanFollow,
  WriteAction,
} from "./types";
import { CONTENT_GROUPS, DEFAULT_FILTER_SETTINGS } from "./types";

/**
 * Axis 1: does the viewer satisfy the content's intended exposure circle?
 * This has nothing to do with gender or classification — it's the same
 * "who is this addressed to" check any social network needs.
 */
export function viewerSatisfiesAudience(
  viewer: Viewer,
  audience: ContentAudience
): boolean {
  switch (audience.kind) {
    case "public":
      return true;
    case "followers_only":
      return (
        viewer.userId === audience.authorId ||
        viewer.following.has(audience.authorId)
      );
    case "group":
      return viewer.groupMemberships.has(audience.groupId);
    case "family_space":
      return viewer.familySpaceMemberships.has(audience.spaceId);
  }
}

/** A viewer satisfies a multi-audience exposure iff they satisfy ANY audience. */
export function viewerSatisfiesExposure(
  viewer: Viewer,
  exposure: ContentExposure
): boolean {
  return exposure.some((a) => viewerSatisfiesAudience(viewer, a));
}

/**
 * THE audience-combination rule (SQL mirror: visibility.audience_set_valid).
 * Nothing else in the codebase may restate it.
 *  - at least one audience;
 *  - public includes everyone, so it is exclusive;
 *  - a Family Space never mixes with a non-Family-Space audience (several
 *    Family Spaces together are fine). Pending Eli's confirmation (plan §2a).
 */
export function isAudienceSetValid(audiences: readonly ContentAudience[]): boolean {
  if (audiences.length === 0) return false;
  if (audiences.some((a) => a.kind === "public")) return audiences.length === 1;
  const family = audiences.filter((a) => a.kind === "family_space").length;
  return family === 0 || family === audiences.length;
}

/**
 * Whether the viewer may see a post at all. Post TEXT is never classification-
 * filtered; this is exposure + blocks + draft state only. A draft is the
 * author's alone. Mute is deliberately absent: it only affects the feed
 * (postFeedPlacement) and comment display, never reachability.
 *
 * A banned author's post and a removed post are hidden from everyone, the
 * author included: a ban hides the person's content until an appeal restores it.
 */
export function canViewPost(viewer: Viewer, post: PostContext): boolean {
  if (viewer.banned || post.authorBanned || post.removed || post.deletedByOwner) return false;
  if (post.status === "draft") return viewer.userId === post.authorId;
  if (viewer.blockedUsers.has(post.authorId)) return false;
  return viewerSatisfiesExposure(viewer, post.exposure);
}

/**
 * A comment inherits its post's visibility; blocked and muted authors are
 * hidden, and banned or removed comments are hidden from everyone (as posts).
 */
export function canViewComment(viewer: Viewer, comment: CommentContext): boolean {
  return (
    !comment.authorBanned &&
    !comment.removed &&
    !comment.deletedByOwner &&
    canViewPost(viewer, comment.post) &&
    !viewer.blockedUsers.has(comment.authorId) &&
    !viewer.mutedUsers.has(comment.authorId)
  );
}

/**
 * Where a post may appear in the viewer's main feed. Family Space posts never
 * do (01 §2.3.1: they surface only in the spaces rail and the single-post
 * screen). The 1-in-5 cap on suggested posts is a ranking-seam concern, not
 * a visibility rule.
 */
export function postFeedPlacement(viewer: Viewer, post: PostContext): FeedPlacement {
  if (!canViewPost(viewer, post)) return "none";
  if (post.status !== "published") return "none";
  if (post.exposure.some((a) => a.kind === "family_space")) return "none";
  if (viewer.mutedUsers.has(post.authorId)) return "none";

  const followed =
    viewer.userId === post.authorId ||
    viewer.following.has(post.authorId) ||
    post.exposure.some((a) => a.kind === "group" && viewer.groupMemberships.has(a.groupId));
  if (followed) return "followed";

  const isPublicPersonal =
    post.sourceKind === "profile" && post.exposure.some((a) => a.kind === "public");
  if (
    isPublicPersonal &&
    viewer.filterSettings.showSuggestedPosts &&
    !viewer.suppressedSuggestions.has(post.authorId)
  ) {
    return "suggested";
  }
  return "none";
}

/**
 * Share-to-group (03 §5.3). Allowed iff the viewer can see the post, belongs
 * to the target group, the post has no Family Space audience, and either the
 * post is public, or the target is already one of its audiences, or every
 * audience is a public group (so nothing narrower than the target's own reach
 * is widened). Reading "every group audience" as "every audience" is a
 * deliberate tightening — see the Phase 4 report.
 */
export function canSharePostInternally(
  viewer: Viewer,
  post: PostContext,
  targetGroupId: string,
  groupVisibility: ReadonlyMap<string, GroupVisibility>
): boolean {
  if (post.status !== "published" || !canViewPost(viewer, post)) return false;
  if (!viewer.groupMemberships.has(targetGroupId)) return false;
  if (post.exposure.some((a) => a.kind === "family_space")) return false;
  if (post.exposure.some((a) => a.kind === "public")) return true;
  if (post.exposure.some((a) => a.kind === "group" && a.groupId === targetGroupId)) {
    return true;
  }
  return post.exposure.every(
    (a) => a.kind === "group" && groupVisibility.get(a.groupId) === "public"
  );
}

/** External link: public posts only, and only to someone who can see them. */
export function canCopyExternalLink(viewer: Viewer, post: PostContext): boolean {
  return (
    post.status === "published" &&
    canViewPost(viewer, post) &&
    post.exposure.length === 1 &&
    post.exposure[0].kind === "public"
  );
}

/**
 * Follow suggestions. Composes the viewer's search-separation preference with
 * the TARGET's own discoverability: a target who limits discovery to
 * followers is, by definition, not suggestable to someone who is not one.
 */
export function canSuggestUserToFollow(
  viewer: Viewer,
  target: { userId: string; gender: Gender; discoverableInSearch: DiscoverableInSearch }
): boolean {
  if (target.userId === viewer.userId) return false;
  if (viewer.following.has(target.userId)) return false;
  if (viewer.blockedUsers.has(target.userId)) return false;
  if (viewer.mutedUsers.has(target.userId)) return false;
  if (viewer.suppressedSuggestions.has(target.userId)) return false;
  if (target.discoverableInSearch !== "everyone") return false;
  return canDiscoverUserInSearch(viewer, target.gender);
}

/**
 * Axis 2: does the viewer's personal filter settings permit this media's
 * per-group levels (ADR 0018) — independent of exposure, and independent of
 * who uploaded it. See visibility-model.md §3.
 *
 * Family Space context lifts the sex group only (visibility-model.md §8,
 * ADR 0018 §4) — and exposure (Axis 1) above is NOT lifted; a Family Space
 * post is still only visible to Family Space members.
 */
export function viewerSatisfiesClassification(
  viewer: Viewer,
  media: { classification: MediaClassification; levels: ContentLevels | null },
  isWithinViewersFamilySpace: boolean
): boolean {
  switch (media.classification) {
    case "removed":
      // Prohibited content: no setting, space or carve-out reaches it.
      return false;
    case "unclassified":
    case "pending_review":
      // Fail CLOSED: nothing is known, or a human has not decided. No viewer
      // setting can opt into either, and a Family Space does not lift it.
      //
      // This withholds the reference, not the row: media_items stays
      // SELECTable so the UI can render a "processing" state. The uploader is
      // unaffected — canViewMedia short-circuits for them before this axis.
      return false;
    case "general":
    case "contains_women":
      break;
  }
  // A resolved row always carries levels (DB CHECK); a null here is a defect
  // upstream and is withheld rather than guessed at.
  if (media.levels === null) return false;

  const max = viewer.filterSettings.contentLevels;
  for (const g of CONTENT_GROUPS) {
    // The Family Space exception is about modesty between relatives (invariant
    // #6, ADR 0018 §4). It lifts the sex group and nothing else.
    if (g === "sex" && isWithinViewersFamilySpace) continue;
    if (media.levels[g] > max[g]) return false;
  }
  return true;
}

/**
 * The single entry point every layer (DB policy logic mirrored in SQL,
 * API handlers, UI components) should conceptually match. This is the
 * canonical definition referenced by docs/architecture/visibility-model.md
 * §3 — keep that doc and this function in sync if either changes.
 */
export function canViewMedia(
  viewer: Viewer,
  media: MediaItemContext
): boolean {
  // The uploader always sees their own content, regardless of classification,
  // exposure, or their own filter settings. This subsumes the frozen
  // (pending_review) uploader case that used to be a separate caller concern.
  // Removed media is the one exception: it is hidden from the uploader too
  // (Phase 8 plan §2 fork 22). A banned viewer sees nothing, their own included,
  // and media whose parent is gone is gone for its uploader too.
  if (viewer.banned || media.parentGone) return false;
  if (viewer.userId === media.uploaderId) return media.classification !== "removed";

  return (
    viewerSatisfiesExposure(viewer, media.exposure) &&
    viewerSatisfiesClassification(viewer, media, media.isWithinViewersFamilySpace)
  );
}

/**
 * Whether the viewer may know a media item exists at all (SQL mirror: the
 * media_select policy on media_items), given its parent is visible. Distinct
 * from canViewMedia: a row withheld only by the viewer's filter stays visible
 * so the client can render a placeholder. A frozen (pending_review) or removed
 * item is the uploader's alone — they see "under review" / "the media was
 * removed"; for everyone else it does not exist (Phase 8 plan §2 fork 22).
 */
export function isMediaRowVisible(
  viewer: Viewer,
  media: Pick<MediaItemContext, "classification" | "exposure" | "uploaderId" | "parentGone">
): boolean {
  if (viewer.banned || media.parentGone) return false;
  if (viewer.userId === media.uploaderId) return true;
  if (viewer.blockedUsers.has(media.uploaderId)) return false;
  if (media.classification === "pending_review" || media.classification === "removed") return false;
  return viewerSatisfiesExposure(viewer, media.exposure);
}

/**
 * Whether a viewer should see another user's profile photo as the real
 * image vs. a neutral generic avatar. See
 * docs/product/05-personal-area-spec.md §2.6.1 — this is filtering, not
 * blocking, and must be presented identically to any other neutral avatar.
 */
export function canViewProfilePhoto(
  viewer: Viewer,
  photo: { classification: MediaClassification; levels: ContentLevels | null; ownerId: string; ownerBanned: boolean }
): boolean {
  // A banned profile is hidden from everyone, the owner included; a banned viewer sees no one's.
  if (photo.ownerBanned || viewer.banned) return false;
  // The owner always sees their own profile photo (same principle as
  // canViewMedia's uploader rule, including its `removed` exception).
  if (viewer.userId === photo.ownerId) return photo.classification !== "removed";
  // Avatar opt-out lifts the sex group only (Eli, 2026-11-02), mirroring the Family Space exception.
  return viewerSatisfiesClassification(viewer, photo, /* lift sex */ !viewer.filterSettings.filterAppliesToAvatars);
}

/**
 * Whether a viewer should see another user's account at all in
 * gender-separable surfaces (search, message-recipient lookup). This is
 * always opt-in separation — default is unfiltered. See
 * docs/product/08-search-spec.md §3.2.1 and
 * docs/product/09-messages-spec.md §5.2.1.
 */
export function canDiscoverUserInSearch(
  viewer: Viewer,
  targetGender: Gender
): boolean {
  if (!viewer.filterSettings.genderSeparationInSearch) return true;
  return targetGender === viewer.gender;
}

export function canSendMessageRequest(
  viewer: Viewer,
  recipientGender: Gender,
  recipientFilterSettings: FilterSettings
): boolean {
  if (recipientFilterSettings.genderSeparationInMessages) {
    return recipientGender === viewer.gender;
  }
  return true;
}

/**
 * Resolve the default FilterSettings for a newly created account. Pure
 * function of declared gender — see types.ts for the actual default
 * values and why they're framed as defaults, not rules.
 */
export function resolveDefaultFilterSettings(gender: Gender): FilterSettings {
  const defaults = DEFAULT_FILTER_SETTINGS[gender];
  return { ...defaults, contentLevels: { ...defaults.contentLevels } };
}

/**
 * What the UPLOADER is told about their own media. Distinct from every other
 * rule in this file: those decide what a viewer may see, this decides what the
 * person who uploaded it is shown about its progress through the pipeline.
 *
 * It lives here because the interesting case is gender-conditioned, and every
 * gender-conditioned rule in the product belongs in one place where it can be
 * read against the symmetry requirements (invariants #3 and #4).
 */
export type UploaderMediaState =
  | "processing" // queued or in flight — not yet visible to others
  | "under_review" // frozen for human moderation
  | "filtered_for_some_viewers" // some group at level ≥ 1 the uploader is told about
  | "published"
  | "removed"; // a reviewer found it prohibited; hidden from everyone

/**
 * Which groups the uploader is told about. Every group at level ≥ 1 — except
 * that `sex` is reported to a male uploader only: master spec §4.4.2 carries an
 * explicit ⏳ over whether a woman uploading content containing women should be
 * told, and an open question is not answered in code. Single place to change.
 *
 * Note this affects only what the uploader is TOLD. The filtering mechanism
 * itself is identical regardless of who uploaded the media — the product
 * classifies content, never users (invariant #1).
 */
export function noticeGroupsFor(levels: ContentLevels | null, uploaderGender: Gender): ContentGroup[] {
  if (levels === null) return [];
  return CONTENT_GROUPS.filter((g) => levels[g] >= 1 && (g !== "sex" || uploaderGender === "male"));
}

/**
 * Note what this is NOT: it never says the upload was blocked or rejected,
 * because it never is (master spec §3.5 — the legal core of the product). Every
 * state here describes where the media has got to, not a judgment of it.
 */
export function resolveUploaderMediaState(
  classification: MediaClassification,
  levels: ContentLevels | null,
  uploaderGender: Gender
): UploaderMediaState {
  switch (classification) {
    case "unclassified":
      return "processing";
    case "pending_review":
      return "under_review";
    case "removed":
      return "removed";
    case "general":
    case "contains_women":
      return noticeGroupsFor(levels, uploaderGender).length > 0 ? "filtered_for_some_viewers" : "published";
  }
}

/**
 * Whether the viewer may read counts at all (SQL: follower_count,
 * following_count, group_member_count, family_space_member_count answer 0 or
 * null otherwise). A banned session reads nothing (security review M2).
 */
export function canViewCounts(viewer: Viewer): boolean {
  return !viewer.banned;
}

/**
 * Whether the viewer may be told how many members a Family Space has. A Family
 * Space is private to its members, so even its size is theirs only (a number,
 * never a list: invariant #5). SQL mirror: `public.family_space_member_count`.
 */
export function canViewFamilySpaceMemberCount(viewer: Viewer, spaceId: string): boolean {
  return canViewCounts(viewer) && viewer.familySpaceMemberships.has(spaceId);
}

/**
 * Whether the viewer may see a profile at all (SQL: profiles_select). A banned
 * profile is hidden from everyone, its owner included; a deleted one from
 * everyone but its owner; a block hides it both ways.
 */
export function canViewProfile(viewer: Viewer, target: ProfileTarget): boolean {
  if (viewer.banned || target.banned) return false;
  if (viewer.userId === target.userId) return true;
  return !target.deleted && !viewer.blockedUsers.has(target.userId);
}

/**
 * Whether a post belongs on its author's profile (05 §2.2, Phase 5a decision
 * 14; SQL: visibility.is_profile_post). Posts written inside a group page, and
 * anything addressed to a Family Space, never appear on a profile, not even
 * to the author. Who may see it is canViewPost's question, not this one's.
 */
export function isProfilePost(post: PostContext): boolean {
  return (
    post.status === "published" &&
    post.sourceKind === "profile" &&
    !post.exposure.some((a) => a.kind === "family_space") &&
    !post.removed &&
    !post.deletedByOwner
  );
}

/**
 * The profile grid (05 §2.6.2; SQL: public.profile_grid): a profile post the
 * viewer may see, with at least one media item the viewer may see. Its tile is
 * the first such item.
 */
export function canAppearInProfileGrid(
  viewer: Viewer,
  post: PostContext,
  media: readonly MediaItemContext[]
): boolean {
  return isProfilePost(post) && canViewPost(viewer, post) && media.some((m) => canViewMedia(viewer, m));
}

/**
 * Follow (SQL: visibility.can_follow, behind the follows insert policy). An
 * approval-only account is not followable until follow requests exist (Phase
 * 7, plan decision 7).
 */
export function canFollow(viewer: Viewer, target: ProfileTarget & { whoCanFollow: WhoCanFollow }): boolean {
  return (
    target.userId !== viewer.userId &&
    !viewer.following.has(target.userId) &&
    canViewProfile(viewer, target) &&
    target.whoCanFollow === "everyone"
  );
}

/** Who follows whom is the owner's alone (invariant #5). SQL: my_follow_list takes no target. */
export function canViewFollowList(viewer: Viewer, ownerId: string): boolean {
  return !viewer.banned && viewer.userId === ownerId;
}

/**
 * Whether a membership counts towards the groups number another viewer sees
 * on a profile (plan decision 15; SQL: public.group_count). A hidden group
 * never leaks, not even as a number; the owner counts all of theirs.
 */
export function countsGroupMembership(viewer: Viewer, ownerId: string, groupVisibility: GroupVisibility): boolean {
  return viewer.userId === ownerId || groupVisibility === "public" || groupVisibility === "private_visible";
}

/** Declared gender is readable by its owner only (decision 12; SQL: profiles_visible, my_profile). */
export function canViewProfileGender(viewer: Viewer, ownerId: string): boolean {
  return !viewer.banned && viewer.userId === ownerId;
}

export type ProfileAvatar = "photo" | "preset" | "initial";

/**
 * Which avatar the viewer is shown (plan §3.2; SQL: profiles_visible +
 * media_items_visible). A filtered photo falls back to the initial, which is
 * indistinguishable from having no photo (05 §2.6.1, legal #17). A profile
 * carries at most one of photo and preset (DB check).
 */
export function resolveProfileAvatar(
  viewer: Viewer,
  profile: {
    ownerId: string;
    ownerBanned: boolean;
    photo: { classification: MediaClassification; levels: ContentLevels | null } | null;
    preset: AvatarPreset | null;
  }
): ProfileAvatar {
  if (viewer.banned || profile.ownerBanned) return "initial";
  if (
    profile.photo &&
    canViewProfilePhoto(viewer, { ...profile.photo, ownerId: profile.ownerId, ownerBanned: profile.ownerBanned })
  ) {
    return "photo";
  }
  return profile.preset ? "preset" : "initial";
}

/** What a visibility decision about a direct message needs to know. */
export interface MessageContext {
  senderId: string;
  /** The two participants of its conversation. */
  participants: readonly [string, string];
  senderBanned: boolean;
  /** `removed_at`: an admin removed it. */
  removed: boolean;
  /** Kept under a legal hold after its sender deleted it. */
  deletedByOwner: boolean;
}

/**
 * Whether the viewer may read a message (SQL: messages_select_participant +
 * messages_hidden): participants only; a removed message, a kept one, and a
 * banned sender's are hidden from both parties.
 */
export function canViewMessage(viewer: Viewer, message: MessageContext): boolean {
  return (
    !viewer.banned &&
    message.participants.includes(viewer.userId) &&
    !message.senderBanned &&
    !message.removed &&
    !message.deletedByOwner
  );
}

/** Whether the viewer may read a message request: its two parties, unless the sender is banned. */
export function canViewMessageRequest(
  viewer: Viewer,
  request: { senderId: string; recipientId: string; senderBanned: boolean }
): boolean {
  return (
    !viewer.banned &&
    (viewer.userId === request.senderId || viewer.userId === request.recipientId) &&
    !request.senderBanned
  );
}

/** What a suspension stops: creating and editing content, not browsing, interacting, reporting or appealing. */
const SUSPENSION_BLOCKS: ReadonlySet<WriteAction> = new Set<WriteAction>([
  "post",
  "comment",
  "message",
  "message_request",
  "profile_edit",
  "media_upload",
]);

/**
 * Whether an account may perform a write (Phase 8 plan §2 fork 16, §4.4; SQL
 * mirror: visibility.account_write_allowed). A banned user may only appeal —
 * the appeal form is the one door the banned screen leaves open.
 */
export function accountWriteAllowed(account: AccountState, action: WriteAction, now: Date): boolean {
  if (account.status === "banned") return action === "appeal";
  if (account.status === "inactive") return false;
  const suspended = account.suspendedUntil !== null && account.suspendedUntil.getTime() > now.getTime();
  return !(suspended && SUSPENSION_BLOCKS.has(action));
}
