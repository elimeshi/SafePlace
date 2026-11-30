import { describe, expect, it } from "vitest";
import {
  canAppearInProfileGrid,
  canFollow,
  canViewFollowList,
  canViewProfile,
  canViewProfileGender,
  countsGroupMembership,
  isProfilePost,
  resolveDefaultFilterSettings,
  resolveProfileAvatar,
} from "../rules";
import type { ContentExposure, ContentLevels, MediaItemContext, PostContext, Viewer } from "../types";

function makeViewer(overrides: Partial<Viewer> = {}): Viewer {
  return {
    userId: "me",
    gender: "male",
    filterSettings: resolveDefaultFilterSettings("male"),
    groupMemberships: new Set(),
    familySpaceMemberships: new Set(),
    following: new Set(),
    blockedUsers: new Set(),
    mutedUsers: new Set(),
    suppressedSuggestions: new Set(),
    banned: false,
    ...overrides,
  };
}

const lv = (o: Partial<ContentLevels> = {}): ContentLevels => ({ sex: 0, violence: 0, religion: 0, addictions: 0, ...o });
const PUBLIC: ContentExposure = [{ kind: "public" }];
const post = (o: Partial<PostContext> = {}): PostContext => ({
  authorId: "author",
  status: "published",
  exposure: PUBLIC,
  sourceKind: "profile",
  authorBanned: false,
  removed: false,
  deletedByOwner: false,
  ...o,
});
const media = (o: Partial<MediaItemContext> = {}): MediaItemContext => ({
  classification: "general",
  levels: lv(),
  exposure: PUBLIC,
  uploaderId: "author",
  isWithinViewersFamilySpace: false,
  parentGone: false,
  ...o,
});
const target = { userId: "t", banned: false, deleted: false };

describe("canViewProfile (plan §3.1)", () => {
  const cases: [string, Viewer, typeof target, boolean][] = [
    ["stranger", makeViewer(), target, true],
    ["self", makeViewer({ userId: "t" }), target, true],
    ["blocked either way", makeViewer({ blockedUsers: new Set(["t"]) }), target, false],
    ["deleted, to others", makeViewer(), { ...target, deleted: true }, false],
    ["deleted, to its owner", makeViewer({ userId: "t" }), { ...target, deleted: true }, true],
    ["banned, to others", makeViewer(), { ...target, banned: true }, false],
    ["banned, to its owner", makeViewer({ userId: "t" }), { ...target, banned: true }, false],
    ["banned viewer", makeViewer({ banned: true }), target, false],
  ];
  for (const [label, v, t, want] of cases) it(label, () => expect(canViewProfile(v, t)).toBe(want));
});

describe("isProfilePost (decision 14)", () => {
  const cases: [string, PostContext, boolean][] = [
    ["published profile post", post(), true],
    ["followers / group audiences", post({ exposure: [{ kind: "followers_only", authorId: "author" }, { kind: "group", groupId: "g" }] }), true],
    ["draft", post({ status: "draft" }), false],
    ["written in a group", post({ sourceKind: "group", exposure: [{ kind: "group", groupId: "g" }] }), false],
    ["addressed to a Family Space", post({ exposure: [{ kind: "family_space", spaceId: "s" }] }), false],
    ["removed", post({ removed: true }), false],
    ["kept after its author deleted it", post({ deletedByOwner: true }), false],
  ];
  for (const [label, p, want] of cases) it(label, () => expect(isProfilePost(p)).toBe(want));
});

describe("canAppearInProfileGrid (§3.3)", () => {
  const v = makeViewer(); // male default: sex max 0
  const cases: [string, Viewer, PostContext, MediaItemContext[], boolean][] = [
    ["one visible item", v, post(), [media()], true],
    ["no media", v, post(), [], false],
    ["only filtered items", v, post(), [media({ classification: "contains_women", levels: lv({ sex: 1 }) })], false],
    ["a filtered and a visible item", v, post(), [media({ classification: "contains_women", levels: lv({ sex: 1 }) }), media()], true],
    ["only unclassified / pending items", v, post(), [media({ classification: "unclassified", levels: null }), media({ classification: "pending_review", levels: null })], false],
    ["removed item", v, post(), [media({ classification: "removed" })], false],
    ["own unclassified item", makeViewer({ userId: "author" }), post(), [media({ classification: "unclassified", levels: null })], true],
    ["post not visible (followers only, not following)", v, post({ exposure: [{ kind: "followers_only", authorId: "author" }] }), [media()], false],
    ["not a profile post", v, post({ sourceKind: "group", exposure: [{ kind: "group", groupId: "g" }] }), [media()], false],
  ];
  for (const [label, viewer, p, m, want] of cases) it(label, () => expect(canAppearInProfileGrid(viewer, p, m)).toBe(want));
});

describe("canFollow (decision 7)", () => {
  const t = { ...target, whoCanFollow: "everyone" as const };
  const cases: [string, Viewer, typeof t | { userId: string; banned: boolean; deleted: boolean; whoCanFollow: "approval_required" }, boolean][] = [
    ["stranger, open account", makeViewer(), t, true],
    ["approval-only account", makeViewer(), { ...t, whoCanFollow: "approval_required" }, false],
    ["self", makeViewer({ userId: "t" }), t, false],
    ["already following", makeViewer({ following: new Set(["t"]) }), t, false],
    ["blocked either way", makeViewer({ blockedUsers: new Set(["t"]) }), t, false],
    ["banned target", makeViewer(), { ...t, banned: true }, false],
    ["deleted target", makeViewer(), { ...t, deleted: true }, false],
    ["banned viewer", makeViewer({ banned: true }), t, false],
  ];
  for (const [label, v, tt, want] of cases) it(label, () => expect(canFollow(v, tt)).toBe(want));
});

describe("owner-only reads (invariant #5, decision 12)", () => {
  const cases: [string, Viewer, string, boolean][] = [
    ["owner", makeViewer(), "me", true],
    ["anyone else", makeViewer(), "t", false],
    ["banned owner", makeViewer({ banned: true }), "me", false],
  ];
  for (const [label, v, owner, want] of cases) {
    it(`follow list: ${label}`, () => expect(canViewFollowList(v, owner)).toBe(want));
    it(`gender: ${label}`, () => expect(canViewProfileGender(v, owner)).toBe(want));
  }
});

describe("countsGroupMembership (decision 15)", () => {
  const cases: [string, string, "public" | "private_visible" | "private_hidden", boolean][] = [
    ["other, public", "t", "public", true],
    ["other, private visible", "t", "private_visible", true],
    ["other, private hidden", "t", "private_hidden", false],
    ["self, private hidden", "me", "private_hidden", true],
  ];
  for (const [label, owner, vis, want] of cases) it(label, () => expect(countsGroupMembership(makeViewer(), owner, vis)).toBe(want));
});

describe("resolveProfileAvatar (§3.2)", () => {
  const women = { classification: "contains_women" as const, levels: lv({ sex: 1 }) };
  const general = { classification: "general" as const, levels: lv() };
  const optOut = makeViewer({ filterSettings: { ...resolveDefaultFilterSettings("male"), filterAppliesToAvatars: false } });
  const profile = (o: Partial<Parameters<typeof resolveProfileAvatar>[1]> = {}) => ({
    ownerId: "t",
    ownerBanned: false,
    photo: null,
    preset: null,
    ...o,
  });
  const cases: [string, Viewer, ReturnType<typeof profile>, string][] = [
    ["general photo", makeViewer(), profile({ photo: general }), "photo"],
    ["filtered photo falls back to the initial", makeViewer(), profile({ photo: women }), "initial"],
    ["avatar opt-out lifts sex", optOut, profile({ photo: women }), "photo"],
    ["avatar opt-out does not lift violence", optOut, profile({ photo: { classification: "general", levels: lv({ violence: 1 }) } }), "initial"],
    ["unclassified photo, to others", makeViewer(), profile({ photo: { classification: "unclassified", levels: null } }), "initial"],
    ["unclassified photo, to its owner", makeViewer({ userId: "t" }), profile({ photo: { classification: "unclassified", levels: null } }), "photo"],
    ["removed photo, to its owner", makeViewer({ userId: "t" }), profile({ photo: { classification: "removed", levels: null } }), "initial"],
    ["preset", makeViewer(), profile({ preset: "p07" }), "preset"],
    ["preset, to its owner", makeViewer({ userId: "t" }), profile({ preset: "p01" }), "preset"],
    ["none", makeViewer(), profile(), "initial"],
    ["banned owner's preset", makeViewer(), profile({ ownerBanned: true, preset: "p01" }), "initial"],
    ["banned owner's photo, to the owner", makeViewer({ userId: "t" }), profile({ ownerBanned: true, photo: general }), "initial"],
    ["banned viewer", makeViewer({ banned: true }), profile({ photo: general }), "initial"],
  ];
  for (const [label, v, p, want] of cases) it(label, () => expect(resolveProfileAvatar(v, p)).toBe(want));
});
