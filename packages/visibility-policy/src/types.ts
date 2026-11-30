/**
 * Core types for the gender-conditioned visibility model.
 *
 * See docs/architecture/visibility-model.md for the full rationale.
 * Do not duplicate these types elsewhere — packages/shared-types and every
 * app should import from here for anything visibility-related.
 */

export type Gender = "male" | "female";

/**
 * The four classification groups (ADR 0018). Order is stable and is the order
 * every per-group structure in the product uses.
 */
export const CONTENT_GROUPS = ["sex", "violence", "religion", "addictions"] as const;
export type ContentGroup = (typeof CONTENT_GROUPS)[number];

/** A level the MODEL may report. 3 is prohibited content and never auto-publishes. */
export type ContentLevel = 0 | 1 | 2 | 3;
/** A level a VIEWER may accept. There is no viewer setting that opts into 3. */
export type ViewerMaxLevel = 0 | 1 | 2;

export const PROHIBITED_LEVEL = 3;

/** The top of each ladder. Addictions has two steps (Eli dropped "alcohol present"). */
export const MAX_LEVEL_BY_GROUP: Readonly<Record<ContentGroup, ContentLevel>> = {
  sex: 3,
  violence: 3,
  religion: 3,
  addictions: 2,
};

/** Resolved levels of one media item. NULL on the row until classified. */
export type ContentLevels = Readonly<Record<ContentGroup, ContentLevel>>;
/** The viewer's maximum accepted level per group. */
export type ViewerContentLevels = Readonly<Record<ContentGroup, ViewerMaxLevel>>;

export function isContentLevels(value: unknown): value is ContentLevels {
  if (value === null || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return CONTENT_GROUPS.every((g) => {
    const n = v[g];
    return Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_LEVEL_BY_GROUP[g];
  });
}

/**
 * The resolved classification state of a single media item, as produced by
 * the moderation pipeline (services/moderation-pipeline). UI and policy
 * code must only ever read this resolved enum — never a raw model
 * confidence score. See docs/architecture/moderation-pipeline.md.
 */
export type MediaClassification =
  | "unclassified" // queued, not yet scored
  | "general" // low probability of containing women — unfiltered
  | "pending_review" // medium probability — frozen pending human moderation
  | "contains_women" // high probability — subject to viewer filtering
  | "removed"; // a reviewer marked it prohibited — hidden from everyone, the uploader included

/**
 * One audience a post (or any content) is addressed to. Orthogonal to
 * classification — evaluated independently.
 */
export type ContentAudience =
  | { kind: "public" }
  | { kind: "followers_only"; authorId: string }
  | { kind: "group"; groupId: string }
  | { kind: "family_space"; spaceId: string };

/**
 * Axis 1 (see visibility-model.md §2): who the content is addressed to. A
 * NON-EMPTY list of audiences (Phase 4 multi-select, plan §2a); content is
 * exposed to a viewer who satisfies ANY of them. Whether a given list is a
 * legal combination is `isAudienceSetValid`'s job, not the type's.
 */
export type ContentExposure = readonly [ContentAudience, ...ContentAudience[]];

export type PostStatus = "draft" | "published";
export type PostSourceKind = "profile" | "group" | "family_space";
export type GroupVisibility = "public" | "private_visible" | "private_hidden";
export type DiscoverableInSearch = "everyone" | "followers_only" | "nobody";
/** Who may follow a profile. "approval_required" accounts are not followable until follow requests exist (Phase 7). */
export type WhoCanFollow = "everyone" | "approval_required";

/** The 12 code-drawn, non-figurative avatar presets (app assets, not user media: no pipeline). SQL: profiles_avatar_preset_check. */
export const AVATAR_PRESETS = ["p01", "p02", "p03", "p04", "p05", "p06", "p07", "p08", "p09", "p10", "p11", "p12"] as const;
export type AvatarPreset = (typeof AVATAR_PRESETS)[number];

/** What a profile-level decision needs to know about its owner. */
export interface ProfileTarget {
  userId: string;
  /** account_status = 'banned': hidden from everyone, the owner included. */
  banned: boolean;
  /** account_status = 'deleted': hidden from everyone but the owner. */
  deleted: boolean;
}
export type FeedPlacement = "followed" | "suggested" | "none";

/** What a visibility decision about a post needs to know. */
export interface PostContext {
  authorId: string;
  status: PostStatus;
  exposure: ContentExposure;
  sourceKind: PostSourceKind;
  /** A banned author's content is hidden from everyone while the ban stands (Phase 8 plan §2 fork 16). */
  authorBanned: boolean;
  /** `removed_at` is set: an admin removed it (Phase 8 plan §3.4). */
  removed: boolean;
  /**
   * The author deleted it while a legal hold covered it, so it was kept
   * (`deleted_by_owner_at`). Gone for everyone, the author included.
   */
  deletedByOwner: boolean;
}

/** What a visibility decision about a comment needs to know. */
export interface CommentContext {
  authorId: string;
  authorBanned: boolean;
  removed: boolean;
  deletedByOwner: boolean;
  post: PostContext;
}

/**
 * The penalty state of an account (Phase 8 plan §2 fork 16). A suspension is
 * derived from `suspendedUntil` against the clock, so it lapses without a sweep.
 */
export interface AccountState {
  /** "inactive": every other DB status (frozen, pending_deletion, deleted, the unused suspended). It fails closed. */
  status: "active" | "banned" | "inactive";
  suspendedUntil: Date | null;
}

/** Every kind of write an account restriction can gate (SQL: account_write_allowed). */
export type WriteAction =
  | "post"
  | "comment"
  | "message"
  | "message_request"
  | "profile_edit"
  | "media_upload"
  | "interaction" // like, save, follow, mute, block
  | "report"
  | "appeal";

/**
 * A user's personal consumption controls. One per user — see
 * docs/architecture/data-model.md "FilterSettings". Never read denormalized
 * copies of these flags from elsewhere; always resolve them from here.
 */
export interface FilterSettings {
  /**
   * DERIVED: equals `contentLevels.sex === 0`. Kept so existing readers keep
   * working; the DB holds it as a generated column. Never write it — write
   * `contentLevels.sex`.
   */
  hideContentWithWomen: boolean;
  /** Maximum accepted level per group (ADR 0018). */
  contentLevels: ViewerContentLevels;
  /** Hide accounts that are tagged/flagged as women's accounts. */
  hideWomenAccounts: boolean;
  /** Show algorithmically suggested posts from non-followed sources. */
  showSuggestedPosts: boolean;
  /** Apply gender separation within direct messages. */
  genderSeparationInMessages: boolean;
  /** Apply gender separation within search results/discoverability. */
  genderSeparationInSearch: boolean;
  /** Whether the content filter also applies to avatars/profile photos. */
  filterAppliesToAvatars: boolean;
}

/**
 * The minimal viewer context every visibility check needs. Construct this
 * once per request/render from the authenticated user, not ad hoc per
 * check.
 */
export interface Viewer {
  userId: string;
  gender: Gender;
  filterSettings: FilterSettings;
  /** Group IDs the viewer is a member of — needed for group-exposure checks. */
  groupMemberships: ReadonlySet<string>;
  /** Family space IDs the viewer is a confirmed member of. */
  familySpaceMemberships: ReadonlySet<string>;
  /** User IDs the viewer follows — needed for followers-only exposure checks. */
  following: ReadonlySet<string>;
  /**
   * Users with a block edge to or from the viewer (either direction: blocks
   * are mutual invisibility). The DB is the authority; this lets the pure
   * rules mirror it.
   */
  blockedUsers: ReadonlySet<string>;
  /** Users the viewer muted. Not a block: only feed + comment display. */
  mutedUsers: ReadonlySet<string>;
  /**
   * Users the viewer asked not to be suggested ("don't suggest" or "less like
   * this" feedback). Both stop suggestions while ordering is random.
   */
  suppressedSuggestions: ReadonlySet<string>;
  /**
   * The viewer's own account is banned. Their session reads nothing but their
   * restriction state (security review M2; SQL: visibility.viewer_reads_app).
   */
  banned: boolean;
}

export interface MediaItemContext {
  classification: MediaClassification;
  /** Resolved per-group levels; null until classified (and null ⇒ withheld). */
  levels: ContentLevels | null;
  exposure: ContentExposure;
  /**
   * The id of the user who uploaded this media. The uploader always sees their
   * own content — regardless of classification or their own filter settings —
   * so canViewMedia short-circuits to true when viewer.userId === uploaderId.
   */
  uploaderId: string;
  /**
   * True if this media is being evaluated within the context of a
   * confirmed Family Space the viewer belongs to. When true, the sex group's
   * filtering is lifted for this item, and nothing else — see
   * visibility-model.md §8 and ADR 0018 §4. This must be computed from the actual
   * space/membership relationship, never inferred from exposure alone.
   */
  isWithinViewersFamilySpace: boolean;
  /**
   * The parent post, comment or message is gone for everyone: removed by an
   * admin, or deleted by its author under a legal hold. Hides the media from
   * its uploader too (SQL: visibility.media_parent_live).
   */
  parentGone: boolean;
}

/**
 * Default FilterSettings assigned at signup, by declared gender.
 * See docs/product/00-master-spec.md §4.3.1 and §6.2.3.
 *
 * These are *defaults*, not rules — every field here must remain
 * independently user-editable post-signup. See visibility-model.md §5 for
 * why this distinction is legally load-bearing, not cosmetic.
 */
export const DEFAULT_FILTER_SETTINGS: Record<Gender, FilterSettings> = {
  male: {
    hideContentWithWomen: true,
    contentLevels: { sex: 0, violence: 0, religion: 0, addictions: 0 },
    hideWomenAccounts: true,
    showSuggestedPosts: true,
    genderSeparationInMessages: false,
    genderSeparationInSearch: false,
    filterAppliesToAvatars: true,
  },
  female: {
    hideContentWithWomen: false,
    // 1 = modest women visible, immodest not. Confirmed by Eli 2026-11-01.
    contentLevels: { sex: 1, violence: 0, religion: 0, addictions: 0 },
    hideWomenAccounts: false,
    showSuggestedPosts: true,
    genderSeparationInMessages: false,
    genderSeparationInSearch: false,
    filterAppliesToAvatars: false,
  },
};
