/**
 * Phase 5a api-client flows against the real migrations (PGlite): the avatar
 * surface goes through the pipeline (invariant #8) and replacing it deletes
 * the previous row unless moderation retains it; blocks delete follows both
 * ways; follows refuse approval-only accounts; profile_card's unavailable
 * state; the owner-only lists; saved posts drop what became invisible.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  blockUser,
  buildViewerContext,
  follow,
  getMyAvatarState,
  getMyBlockedUsers,
  getMyFollowList,
  getProfileCard,
  getSavedCount,
  getSavedPosts,
  savePost,
  setAvatarPhoto,
  setAvatarPreset,
  unblockUser,
  unfollow,
} from "@safeplace/api-client";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost, setMediaClassification } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";
import { pgliteClient } from "../supabase-adapter";

const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;
const U = { ana: hx("8b0"), ben: hx("8b1"), cal: hx("8b2"), dan: hx("8b3"), eve: hx("8b4"), fay: hx("8b5") };

let db: TestDb;
const raw = (sql: string, params: unknown[] = []) => db.raw.query(sql, params);
const c = (id: string) => pgliteClient(db, id);
const bytes = new Uint8Array([1, 2, 3]);

beforeAll(async () => {
  db = await createTestDb();
  await seedStaff(db.raw);
  for (const [key, id] of Object.entries(U)) {
    await raw(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('gender', $3::text, 'display_name', $4::text))`, [
      id,
      `${key}@pa.test`,
      key === "eve" ? "female" : "male",
      key,
    ]);
  }
}, 120_000);
afterAll(async () => {
  await db.close();
});

const mediaRow = async (id: string) =>
  (await raw(`select id, profile_id, classification from public.media_items where id = $1`, [id])).rows[0] as
    | { id: string; profile_id: string; classification: string }
    | undefined;
const orphaned = async (path: string) => (await raw(`select 1 from moderation.orphaned_objects where storage_path = $1`, [path])).rows.length === 1;
const pathOf = async (id: string) => ((await raw(`select storage_path from public.media_items where id = $1`, [id])).rows[0] as { storage_path: string }).storage_path;

describe("avatar (invariant #8, plan §4.4)", () => {
  it("a photo becomes a profile media row queued for classification; others see the initial until it resolves", async () => {
    const { mediaId } = await setAvatarPhoto(c(U.ana), U.ana, bytes, "image/jpeg");
    expect(await mediaRow(mediaId)).toEqual({ id: mediaId, profile_id: U.ana, classification: "unclassified" });
    expect((await raw(`select 1 from moderation.classification_jobs where media_item_id = $1`, [mediaId])).rows).toHaveLength(1);

    const own = await getProfileCard(c(U.ana), U.ana);
    const other = await getProfileCard(c(U.ben), U.ana);
    expect(own.state === "visible" && own.avatarMediaId).toBe(mediaId);
    expect(other.state === "visible" && other.avatarMediaId).toBeNull();
    expect((await getMyAvatarState(c(U.ana), "male"))?.state).toBe("processing");

    await setMediaClassification(db.raw, mediaId, "general");
    const resolved = await getProfileCard(c(U.ben), U.ana);
    expect(resolved.state === "visible" && resolved.avatarMediaId).toBe(mediaId);
  });

  it("replacing the photo, or choosing a preset, deletes the previous row and queues its bytes", async () => {
    const first = (await setAvatarPhoto(c(U.ana), U.ana, bytes, "image/jpeg")).mediaId;
    const firstPath = await pathOf(first);
    const second = (await setAvatarPhoto(c(U.ana), U.ana, bytes, "image/jpeg")).mediaId;
    expect(await mediaRow(first)).toBeUndefined();
    expect(await orphaned(firstPath)).toBe(true);

    const secondPath = await pathOf(second);
    await setAvatarPreset(c(U.ana), U.ana, "p04");
    expect(await mediaRow(second)).toBeUndefined();
    expect(await orphaned(secondPath)).toBe(true);
    const card = await getProfileCard(c(U.ben), U.ana);
    expect(card.state === "visible" && [card.avatarMediaId, card.avatarPreset]).toEqual([null, "p04"]);
  });

  const retained: [string, (id: string) => Promise<unknown>][] = [
    ["removed", (id) => setMediaClassification(db.raw, id, "removed")],
    ["under a legal hold", (id) => raw(`insert into moderation.legal_holds (media_item_id, reason, set_by) values ($1, 'minors', $2)`, [id, STAFF.admin])],
  ];
  for (const [label, retain] of retained) {
    it(`a previous avatar that is ${label} is kept`, async () => {
      const old = (await setAvatarPhoto(c(U.fay), U.fay, bytes, "image/jpeg")).mediaId;
      await retain(old);
      await setAvatarPreset(c(U.fay), U.fay, "p02");
      expect((await mediaRow(old))?.id).toBe(old);
      expect(await orphaned(await pathOf(old))).toBe(false);
    });
  }
});

describe("blocks and follows (decisions 7, 13)", () => {
  it("blocking deletes follows both ways, hides both profiles, and unblocking restores no follow", async () => {
    await follow(c(U.ben), U.ben, U.cal);
    await follow(c(U.cal), U.cal, U.ben);
    await blockUser(c(U.ben), U.ben, U.cal);
    expect((await raw(`select 1 from public.follows where $1 in (follower_id, followed_id) and $2 in (follower_id, followed_id)`, [U.ben, U.cal])).rows).toEqual([]);
    expect(await getProfileCard(c(U.ben), U.cal)).toEqual({ state: "unavailable" });
    expect(await getProfileCard(c(U.cal), U.ben)).toEqual({ state: "unavailable" });
    expect((await getMyBlockedUsers(c(U.ben))).items.map((b) => b.userId)).toEqual([U.cal]);

    await unblockUser(c(U.ben), U.ben, U.cal);
    expect((await getMyFollowList(c(U.ben), "following")).items).toEqual([]);
    expect((await getProfileCard(c(U.ben), U.cal)).state).toBe("visible");
  });

  it("an approval-only account cannot be followed; an open one can, and the lists are the caller's own", async () => {
    await raw(`update public.profiles set who_can_follow = 'approval_required' where id = $1`, [U.eve]);
    await expect(follow(c(U.dan), U.dan, U.eve)).rejects.toThrow(/row-level security/);
    const card = await getProfileCard(c(U.dan), U.eve);
    expect(card.state === "visible" && card.canFollow).toBe(false);

    await follow(c(U.dan), U.dan, U.ana);
    expect((await getMyFollowList(c(U.dan), "following")).items.map((p) => p.userId)).toEqual([U.ana]);
    expect((await getMyFollowList(c(U.ana), "followers")).items.map((p) => p.userId)).toContain(U.dan);
    await expect(db.asUser(U.dan, (q) => q.query(`select * from public.my_follow_list('everyone')`))).rejects.toThrow(/unknown kind/);
    await unfollow(c(U.dan), U.dan, U.ana);
    expect((await getMyFollowList(c(U.dan), "following")).items).toEqual([]);
  });

  it("a banned user is neither shown nor counted", async () => {
    await follow(c(U.fay), U.fay, U.dan);
    await blockUser(c(U.dan), U.dan, U.eve);
    await raw(`update public.profiles set account_status = 'banned' where id = any($1)`, [[U.fay, U.eve]]);
    expect((await getMyFollowList(c(U.dan), "followers")).items).toEqual([]);
    expect((await getMyBlockedUsers(c(U.dan))).items).toEqual([]);
    const card = await getProfileCard(c(U.ana), U.dan);
    expect(card.state === "visible" && card.followerCount).toBe(0);
    await raw(`update public.profiles set account_status = 'active' where id = any($1)`, [[U.fay, U.eve]]);
  });
});

it("saved posts: newest saved first; a post whose author is blocked drops out", async () => {
  const [p1, p2] = [hx("8c1"), hx("8c2")];
  await insertPublicPost(db.raw, p1, U.cal, "one");
  await insertPublicPost(db.raw, p2, U.dan, "two");
  await savePost(c(U.ana), U.ana, p1);
  await savePost(c(U.ana), U.ana, p2);
  expect((await getSavedPosts(c(U.ana))).items.map((p) => p.id)).toEqual([p2, p1]);
  expect(await getSavedCount(c(U.ana))).toBe(2);
  await blockUser(c(U.ana), U.ana, U.dan);
  const page = await getSavedPosts(c(U.ana));
  expect(page.items.map((p) => [p.id, p.text, Boolean(p.savedAt)])).toEqual([[p1, "one", true]]);
  // The number matches the list: an invisible save is not counted.
  expect(await getSavedCount(c(U.ana))).toBe(1);
});

it("buildViewerContext reads the caller's gender through my_profile", async () => {
  expect((await buildViewerContext(c(U.eve), U.eve)).gender).toBe("female");
});
