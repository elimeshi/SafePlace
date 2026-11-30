/**
 * Phase 5a profile parity (plan §5): profile_card / profile_posts /
 * profile_grid / counts / the follows insert policy / profiles_visible avatars
 * against canViewProfile, isProfilePost, canAppearInProfileGrid, canFollow,
 * countsGroupMembership and resolveProfileAvatar, over one fixture that drives
 * both the seed and the expectations.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  accountWriteAllowed,
  canAppearInProfileGrid,
  canFollow,
  canViewMedia,
  canViewPost,
  canViewProfile,
  countsGroupMembership,
  isProfilePost,
  resolveDefaultFilterSettings,
  resolveProfileAvatar,
  type AvatarPreset,
  type ContentAudience,
  type ContentLevels,
  type ContentExposure,
  type Gender,
  type GroupVisibility,
  type MediaClassification,
  type MediaItemContext,
  type PostContext,
  type PostSourceKind,
  type Viewer,
  type ViewerContentLevels,
  type WhoCanFollow,
} from "@safeplace/visibility-policy";
import { createTestDb, type Querier, type TestDb } from "../harness";
import { insertPost, levelColumns } from "../seed";

const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;
const lv = (o: Partial<ContentLevels> = {}): ContentLevels => ({ sex: 0, violence: 0, religion: 0, addictions: 0, ...o });
const max = (n: 0 | 1 | 2, o: Partial<ViewerContentLevels> = {}): ViewerContentLevels => ({ sex: n, violence: n, religion: n, addictions: n, ...o });

const G_PUB = hx("9a0");
const G_VIS = hx("9a1");
const G_HID = hx("9a2");
const FS = hx("9a3");
const GROUPS: [string, GroupVisibility][] = [[G_PUB, "public"], [G_VIS, "private_visible"], [G_HID, "private_hidden"]];

interface Avatar {
  id: string;
  classification: MediaClassification;
  levels: ContentLevels | null;
}
interface U {
  key: string;
  id: string;
  gender: Gender;
  status: "active" | "banned" | "deleted";
  suspended?: boolean;
  whoCanFollow?: WhoCanFollow;
  levels?: ViewerContentLevels;
  avatarsFiltered?: boolean;
  follows?: string[];
  blocks?: string[];
  groups?: string[];
  spaces?: string[];
  avatar?: Avatar;
  preset?: AvatarPreset;
}

const ID = {
  owner: hx("9b0"),
  stranger: hx("9b1"),
  follower: hx("9b2"),
  blocker: hx("9b3"),
  blockedByOwner: hx("9b4"),
  approval: hx("9b5"),
  suspended: hx("9b6"),
  banned: hx("9b7"),
  deleted: hx("9b8"),
  member: hx("9b9"),
  optOut: hx("9ba"),
  levels2: hx("9bb"),
  woman: hx("9bc"),
  bold: hx("9bd"),
  violent: hx("9be"),
  pending: hx("9bf"),
};

const USERS: U[] = [
  { key: "owner", id: ID.owner, gender: "male", status: "active", groups: [G_PUB, G_VIS, G_HID], spaces: [FS], blocks: [ID.blockedByOwner], avatar: { id: hx("9c0"), classification: "general", levels: lv() } },
  { key: "stranger", id: ID.stranger, gender: "male", status: "active" },
  { key: "follower", id: ID.follower, gender: "male", status: "active", follows: [ID.owner], groups: [G_HID] },
  { key: "blocker", id: ID.blocker, gender: "male", status: "active", blocks: [ID.owner] },
  { key: "blockedByOwner", id: ID.blockedByOwner, gender: "male", status: "active" },
  { key: "approval", id: ID.approval, gender: "female", status: "active", whoCanFollow: "approval_required", preset: "p03" },
  { key: "suspended", id: ID.suspended, gender: "male", status: "active", suspended: true, follows: [ID.owner] },
  { key: "banned", id: ID.banned, gender: "male", status: "banned", follows: [ID.owner], preset: "p05", groups: [G_PUB] },
  { key: "deleted", id: ID.deleted, gender: "male", status: "deleted", follows: [ID.owner] },
  { key: "member", id: ID.member, gender: "male", status: "active", groups: [G_PUB, G_HID], spaces: [FS] },
  { key: "optOut", id: ID.optOut, gender: "male", status: "active", levels: max(0), avatarsFiltered: false },
  { key: "levels2", id: ID.levels2, gender: "female", status: "active", levels: max(2), avatarsFiltered: true },
  { key: "woman", id: ID.woman, gender: "female", status: "active", avatar: { id: hx("9c1"), classification: "contains_women", levels: lv({ sex: 1 }) } },
  { key: "bold", id: ID.bold, gender: "female", status: "active", avatar: { id: hx("9c2"), classification: "contains_women", levels: lv({ sex: 2 }) } },
  { key: "violent", id: ID.violent, gender: "male", status: "active", avatar: { id: hx("9c3"), classification: "general", levels: lv({ violence: 1 }) } },
  { key: "pending", id: ID.pending, gender: "male", status: "active", avatar: { id: hx("9c4"), classification: "pending_review", levels: null } },
];
const BY_ID = new Map(USERS.map((u) => [u.id, u]));
const BLOCK_EDGES = USERS.flatMap((u) => (u.blocks ?? []).map((b) => [u.id, b] as const));

function viewerOf(u: U): Viewer {
  const d = resolveDefaultFilterSettings(u.gender);
  const levels = u.levels ?? d.contentLevels;
  return {
    userId: u.id,
    gender: u.gender,
    filterSettings: { ...d, contentLevels: levels, hideContentWithWomen: levels.sex === 0, filterAppliesToAvatars: u.avatarsFiltered ?? d.filterAppliesToAvatars },
    groupMemberships: new Set(u.groups ?? []),
    familySpaceMemberships: new Set(u.spaces ?? []),
    following: new Set(u.follows ?? []),
    blockedUsers: new Set(BLOCK_EDGES.flatMap(([a, b]) => (a === u.id ? [b] : b === u.id ? [a] : []))),
    mutedUsers: new Set(),
    suppressedSuggestions: new Set(),
    banned: u.status === "banned",
  };
}
const targetOf = (u: U) => ({ userId: u.id, banned: u.status === "banned", deleted: u.status === "deleted" });

// --- the owner's posts: audiences × source × removed, each with media ------------
interface M {
  id: string;
  classification: MediaClassification;
  levels: ContentLevels | null;
}
interface P {
  id: string;
  exposure: ContentExposure;
  source: PostSourceKind;
  removed?: boolean;
  media: M[];
}
const pub: ContentAudience = { kind: "public" };
const fol: ContentAudience = { kind: "followers_only", authorId: ID.owner };
const m = (n: string, classification: MediaClassification, levels: ContentLevels | null = classification === "general" ? lv() : null): M => ({
  id: hx(`9e${n}`),
  classification,
  levels,
});
const POSTS: P[] = [
  { id: hx("9d01"), exposure: [pub], source: "profile", media: [m("01", "general")] },
  { id: hx("9d02"), exposure: [fol], source: "profile", media: [m("02", "general")] },
  { id: hx("9d03"), exposure: [{ kind: "group", groupId: G_PUB }], source: "profile", media: [m("03", "general")] },
  { id: hx("9d04"), exposure: [fol, { kind: "group", groupId: G_HID }], source: "profile", media: [] },
  { id: hx("9d05"), exposure: [{ kind: "family_space", spaceId: FS }], source: "profile", media: [m("05", "general")] },
  { id: hx("9d06"), exposure: [{ kind: "group", groupId: G_PUB }], source: "group", media: [m("06", "general")] },
  { id: hx("9d07"), exposure: [{ kind: "family_space", spaceId: FS }], source: "family_space", media: [] },
  { id: hx("9d08"), exposure: [pub], source: "profile", removed: true, media: [m("08", "general")] },
  // media levels: filtered, unresolved, removed, a second item that is visible
  { id: hx("9d09"), exposure: [pub], source: "profile", media: [m("09", "contains_women", lv({ sex: 1 }))] },
  { id: hx("9d10"), exposure: [pub], source: "profile", media: [m("10", "contains_women", lv({ sex: 2 }))] },
  { id: hx("9d11"), exposure: [pub], source: "profile", media: [m("11", "general", lv({ violence: 1 }))] },
  { id: hx("9d12"), exposure: [pub], source: "profile", media: [m("12", "unclassified")] },
  { id: hx("9d13"), exposure: [pub], source: "profile", media: [m("13", "pending_review")] },
  { id: hx("9d14"), exposure: [pub], source: "profile", media: [m("14", "removed")] },
  { id: hx("9d15"), exposure: [pub], source: "profile", media: [m("15", "contains_women", lv({ sex: 1 })), m("16", "general")] },
];

const postCtx = (p: P): PostContext => ({
  authorId: ID.owner,
  status: "published",
  exposure: p.exposure,
  sourceKind: p.source,
  authorBanned: false,
  removed: p.removed ?? false,
  deletedByOwner: false,
});
const mediaCtx = (v: Viewer, p: P, x: M): MediaItemContext => ({
  classification: x.classification,
  levels: x.levels,
  exposure: p.exposure,
  uploaderId: ID.owner,
  isWithinViewersFamilySpace: p.exposure.some((a) => a.kind === "family_space" && v.familySpaceMemberships.has(a.spaceId)),
  parentGone: p.removed ?? false,
});

let db: TestDb;
const raw = (sql: string, params: unknown[] = []) => db.raw.query(sql, params);
const as = <T,>(u: string, sql: string, params: unknown[] = []) => db.asUser(u, (q: Querier) => q.query<T>(sql, params));

beforeAll(async () => {
  db = await createTestDb();
  for (const u of USERS) {
    await raw(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('gender', $3::text, 'display_name', $4::text))`, [
      u.id,
      `${u.key}@profile.test`,
      u.gender,
      u.key,
    ]);
    const d = resolveDefaultFilterSettings(u.gender);
    const l = u.levels ?? d.contentLevels;
    await raw(
      `update public.filter_settings set max_sex_level = $2, max_violence_level = $3, max_religion_level = $4, max_addictions_level = $5,
         filter_applies_to_avatars = $6 where user_id = $1`,
      [u.id, l.sex, l.violence, l.religion, l.addictions, u.avatarsFiltered ?? d.filterAppliesToAvatars]
    );
    await raw(`update public.profiles set who_can_follow = $2, avatar_preset = $3 where id = $1`, [u.id, u.whoCanFollow ?? "everyone", u.preset ?? null]);
  }
  for (const [g, vis] of GROUPS) await raw(`insert into public.groups (id, name, color, icon, visibility) values ($1, 'g', '#111', 'star', $2)`, [g, vis]);
  await raw(`insert into public.family_spaces (id, name, admin_user_id) values ($1, 'fs', $2)`, [FS, ID.owner]);
  for (const u of USERS) {
    for (const g of u.groups ?? []) await raw(`insert into public.group_members (group_id, user_id) values ($1, $2)`, [g, u.id]);
    for (const s of u.spaces ?? []) await raw(`insert into public.family_space_members (space_id, user_id) values ($1, $2)`, [s, u.id]);
    for (const f of u.follows ?? []) await raw(`insert into public.follows (follower_id, followed_id) values ($1, $2)`, [u.id, f]);
  }
  for (const [a, b] of BLOCK_EDGES) await raw(`insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`, [a, b]);
  for (const [i, p] of POSTS.entries()) {
    await insertPost(db.raw, {
      postId: p.id,
      authorId: ID.owner,
      exposure: p.exposure,
      sourceKind: p.source,
      sourceGroupId: p.source === "group" ? G_PUB : null,
      sourceSpaceId: p.source === "family_space" ? FS : null,
    });
    // Distinct published_at, newest = last in the list.
    await raw(`update public.posts set published_at = now() - make_interval(mins => $2) where id = $1`, [p.id, 100 - i]);
    for (const [j, x] of p.media.entries()) {
      await raw(
        `insert into public.media_items (id, post_id, uploader_id, storage_path, classification, classified_at, created_at,
                                         sex_level, violence_level, religion_level, addictions_level)
         values ($1, $2, $3, $4, $5, now(), now() + make_interval(secs => $6), $7, $8, $9, $10)`,
        [x.id, p.id, ID.owner, `${ID.owner}/${x.id}`, x.classification, j, ...levelColumns(x.classification, x.levels)]
      );
    }
    if (p.removed) await raw(`update public.posts set removed_at = now() where id = $1`, [p.id]);
  }
  for (const u of USERS) {
    if (!u.avatar) continue;
    const a = u.avatar;
    await raw(
      `insert into public.media_items (id, profile_id, uploader_id, storage_path, classification, classified_at,
                                       sex_level, violence_level, religion_level, addictions_level)
       values ($1, $2, $2, $3, $4, now(), $5, $6, $7, $8)`,
      [a.id, u.id, `${u.id}/${a.id}`, a.classification, ...levelColumns(a.classification, a.levels)]
    );
    await raw(`update public.profiles set avatar_media_id = $2 where id = $1`, [u.id, a.id]);
  }
  for (const u of USERS) {
    if (u.suspended) await raw(`update public.profiles set suspended_until = now() + interval '1 day' where id = $1`, [u.id]);
    if (u.status !== "active") await raw(`update public.profiles set account_status = $2 where id = $1`, [u.id, u.status]);
  }
}, 120_000);
afterAll(async () => {
  await db.close();
});

interface Card {
  state: string;
  id: string | null;
  avatar_media_id: string | null;
  avatar_preset: string | null;
  follower_count: number | null;
  following_count: number | null;
  group_count: number | null;
  is_self: boolean | null;
  viewer_follows: boolean | null;
  can_follow: boolean | null;
}
const card = async (viewer: string, target: string): Promise<Card> =>
  (await as<Card>(viewer, `select * from public.profile_card($1)`, [target])).rows[0]!;

/** A counted edge: its other end is neither banned nor deleted. */
const counted = (id: string) => BY_ID.get(id)!.status === "active";

describe("profile_card == canViewProfile, canFollow, counts (viewer × target)", () => {
  for (const viewer of USERS) {
    it(`viewer=${viewer.key}`, async () => {
      const v = viewerOf(viewer);
      for (const target of USERS) {
        const label = `${viewer.key} → ${target.key}`;
        const c = await card(viewer.id, target.id);
        const visible = canViewProfile(v, targetOf(target));
        expect(c.state, label).toBe(visible ? "visible" : "unavailable");
        if (!visible) {
          expect(Object.entries(c).every(([k, x]) => k === "state" || x === null), `${label}: all NULL`).toBe(true);
          continue;
        }
        expect(c.is_self, label).toBe(viewer.id === target.id);
        expect(c.can_follow, `${label}: can_follow`).toBe(canFollow(v, { ...targetOf(target), whoCanFollow: target.whoCanFollow ?? "everyone" }));
        const followers = USERS.filter((u) => (u.follows ?? []).includes(target.id) && counted(u.id)).length;
        const following = (target.follows ?? []).filter(counted).length;
        expect([c.follower_count, c.following_count], `${label}: counts`).toEqual([followers, following]);
        const groups = (target.groups ?? []).filter((g) => countsGroupMembership(v, target.id, GROUPS.find(([id]) => id === g)![1])).length;
        expect(c.group_count, `${label}: group_count`).toBe(groups);
      }
    });
  }

  it("an unknown id is unavailable, and counts about an unavailable profile are NULL", async () => {
    expect((await card(ID.stranger, hx("9ff"))).state).toBe("unavailable");
    const { rows } = await as<{ f: number | null; g: number | null; n: number | null }>(
      ID.blocker,
      `select public.follower_count($1) as f, public.following_count($1) as g, public.group_count($1) as n`,
      [ID.owner]
    );
    expect(rows[0]).toEqual({ f: null, g: null, n: null });
  });
});

describe("follows insert policy == canFollow ∧ accountWriteAllowed(interaction)", () => {
  class Rollback extends Error {}
  const tryFollow = async (viewer: string, target: string): Promise<boolean> => {
    try {
      await db.asUser(viewer, async (q) => {
        await q.query(`insert into public.follows (follower_id, followed_id) values ($1, $2)`, [viewer, target]);
        throw new Rollback();
      });
    } catch (e) {
      if (e instanceof Rollback) return true;
      if (/row-level security|account restricted|duplicate key|no_self_follow/.test((e as Error).message)) return false;
      throw e;
    }
    return false;
  };
  for (const viewer of USERS) {
    it(`viewer=${viewer.key}`, async () => {
      const v = viewerOf(viewer);
      const account = { status: viewer.status === "active" ? "active" : viewer.status === "banned" ? "banned" : "inactive", suspendedUntil: viewer.suspended ? new Date(Date.now() + 86_400_000) : null } as const;
      for (const target of USERS) {
        const want =
          canFollow(v, { ...targetOf(target), whoCanFollow: target.whoCanFollow ?? "everyone" }) &&
          accountWriteAllowed(account, "interaction", new Date());
        expect(await tryFollow(viewer.id, target.id), `${viewer.key} → ${target.key}`).toBe(want);
      }
    });
  }
});

describe("profile_posts == isProfilePost ∧ canViewPost; profile_grid == canAppearInProfileGrid", () => {
  for (const viewer of USERS) {
    it(`viewer=${viewer.key}`, async () => {
      const v = viewerOf(viewer);
      const ownerVisible = canViewProfile(v, targetOf(BY_ID.get(ID.owner)!));
      const newestFirst = [...POSTS].reverse();
      const wantPosts = newestFirst.filter((p) => ownerVisible && isProfilePost(postCtx(p)) && canViewPost(v, postCtx(p))).map((p) => p.id);
      const gotPosts = (await as<{ id: string }>(viewer.id, `select id from public.profile_posts($1, null, null, 50)`, [ID.owner])).rows.map((r) => r.id);
      expect(gotPosts).toEqual(wantPosts);

      const wantGrid = newestFirst
        .filter((p) => ownerVisible && canAppearInProfileGrid(v, postCtx(p), p.media.map((x) => mediaCtx(v, p, x))))
        .map((p) => ({ post_id: p.id, media_id: p.media.find((x) => canViewMedia(v, mediaCtx(v, p, x)))!.id }));
      const gotGrid = (
        await as<{ post_id: string; media_id: string; storage_path: string | null }>(viewer.id, `select post_id, media_id, storage_path from public.profile_grid($1, null, null, 60)`, [ID.owner])
      ).rows;
      expect(gotGrid.map(({ post_id, media_id }) => ({ post_id, media_id }))).toEqual(wantGrid);
      expect(gotGrid.every((r) => r.storage_path === `${ID.owner}/${r.media_id}`)).toBe(true);
    });
  }

  it("keyset paging returns every post exactly once", async () => {
    const all = (await as<{ id: string }>(ID.owner, `select id from public.profile_posts($1, null, null, 50)`, [ID.owner])).rows.map((r) => r.id);
    const paged: string[] = [];
    const cursor: { at: string | null; id: string | null } = { at: null, id: null };
    for (;;) {
      const { rows } = await as<{ id: string; published_at: string }>(ID.owner, `select id, published_at from public.profile_posts($1, $2, $3, 4)`, [
        ID.owner,
        cursor.at,
        cursor.id,
      ]);
      if (rows.length === 0) break;
      paged.push(...rows.map((r) => r.id));
      cursor.at = rows[rows.length - 1]!.published_at;
      cursor.id = rows[rows.length - 1]!.id;
    }
    expect(paged).toEqual(all);
  });
});

describe("profiles_visible avatar == resolveProfileAvatar", () => {
  for (const viewer of USERS) {
    it(`viewer=${viewer.key}`, async () => {
      const v = viewerOf(viewer);
      const { rows } = await as<{ id: string; avatar_media_id: string | null; avatar_preset: string | null }>(
        viewer.id,
        `select id, avatar_media_id, avatar_preset from public.profiles_visible`
      );
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const target of USERS) {
        const row = byId.get(target.id);
        expect(row !== undefined, `${viewer.key} → ${target.key}: row`).toBe(canViewProfile(v, targetOf(target)));
        if (!row) continue;
        const got = row.avatar_media_id ? "photo" : row.avatar_preset ? "preset" : "initial";
        const want = resolveProfileAvatar(v, {
          ownerId: target.id,
          ownerBanned: target.status === "banned",
          photo: target.avatar ?? null,
          preset: target.preset ?? null,
        });
        expect(got, `${viewer.key} → ${target.key}`).toBe(want);
      }
    });
  }
});

describe("gender and privacy columns (decision 12)", () => {
  it("another user cannot read gender or the privacy columns, nor write gender", async () => {
    for (const col of ["gender", "who_can_follow", "default_post_exposure", "discoverable_in_search", "show_online_status", "suspended_until", "*"]) {
      await expect(as(ID.stranger, `select ${col} from public.profiles where id = $1`, [ID.owner]), col).rejects.toThrow(/permission denied/);
    }
    await expect(as(ID.stranger, `update public.profiles set gender = 'female' where id = $1`, [ID.stranger])).rejects.toThrow(/permission denied/);
    await expect(as(ID.stranger, `update public.profiles set show_online_status = false where id = $1`, [ID.stranger])).rejects.toThrow(/permission denied/);
  });

  it("profiles_visible serves gender to its owner only; my_profile returns the caller's own row", async () => {
    const { rows } = await as<{ id: string; gender: string | null }>(ID.woman, `select id, gender from public.profiles_visible where id = any($1)`, [[ID.woman, ID.owner]]);
    expect(new Map(rows.map((r) => [r.id, r.gender]))).toEqual(new Map([[ID.woman, "female"], [ID.owner, null]]));
    const mine = await as<{ id: string; gender: string; who_can_follow: string }>(ID.approval, `select id, gender, who_can_follow from public.my_profile()`);
    expect(mine.rows).toEqual([{ id: ID.approval, gender: "female", who_can_follow: "approval_required" }]);
    expect((await as(ID.banned, `select * from public.my_profile()`)).rows).toEqual([]);
  });

  it("anon can execute none of the Phase 5a functions", async () => {
    const { rows } = await raw(
      `select p.oid::regprocedure::text as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'visibility') and has_function_privilege('anon', p.oid, 'execute')
          and p.proname = any($1::text[])`,
      [["viewer_gender", "my_profile", "follow_suggestions", "profile_visible", "can_follow", "blocks_after_insert", "my_blocked_users",
        "is_profile_post", "profile_posts", "profile_grid", "saved_posts", "my_follow_list", "counted_account", "group_count",
        "follower_count", "following_count", "profile_card", "profiles_avatar_replaced"]]
    );
    expect(rows).toEqual([]);
    const { rows: authed } = await raw(
      `select has_function_privilege('authenticated', 'visibility.counted_account(uuid)', 'execute') as ok`
    );
    expect(authed).toEqual([{ ok: false }]);
  });
});

describe("profile constraints", () => {
  const cases: [string, string, RegExp][] = [
    ["display name of 1 character", `update public.profiles set display_name = 'x' where id = $1`, /profiles_display_name_length/],
    ["display name of 31 characters", `update public.profiles set display_name = repeat('x', 31) where id = $1`, /profiles_display_name_length/],
    ["bio of 301 characters", `update public.profiles set bio = repeat('x', 301) where id = $1`, /profiles_bio_length/],
    ["unknown preset", `update public.profiles set avatar_preset = 'p13' where id = $1`, /profiles_avatar_preset_check/],
    ["photo and preset together", `update public.profiles set avatar_preset = 'p01' where id = $1`, /profiles_one_avatar/],
    ["a post's media as the avatar", `update public.profiles set avatar_media_id = '${hx("9e01")}' where id = $1`, /owner's own media/],
  ];
  for (const [label, sql, err] of cases) {
    it(label, async () => {
      await expect(as(ID.owner, sql, [ID.owner])).rejects.toThrow(err);
    });
  }
  it("the bounds themselves pass, and so does the signup fallback name", async () => {
    await db.asUser(ID.stranger, async (q) => {
      await q.query(`update public.profiles set display_name = 'xy', bio = repeat('x', 300) where id = $1`, [ID.stranger]);
      await q.query(`update public.profiles set display_name = repeat('x', 30) where id = $1`, [ID.stranger]);
      await q.query(`update public.profiles set display_name = 'New member' where id = $1`, [ID.stranger]);
    });
  });
});
