/**
 * Migration 20261122100350_enforcement_hardening (security review of Phase 8a
 * tasks 3–5; task plan 6b). Parity rows for M1, L4, L5 and blocked updates are
 * in enforcement.parity; M2 viewer rows in removed-content.parity; M5 in
 * dedupe; the routing lane in report-routing-v2. This file covers the rest.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type Querier, type TestDb } from "../harness";
import { GROUP2_ID, USER, insertPublicPost, seedFixtures } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;
const author = USER.author.id;
const other = USER.maleFiltered.id;
const BANNED = hx("6b0");
const FROZEN = hx("6b9");
const POST = hx("6b1"); // author's: plain, removed and to-be-purged media
const HELD_POST = hx("6b2"); // author's, under a legal hold
const BANNED_POST = hx("6b3");
const FROZEN_POST = hx("6b4");
const M = {
  plain: hx("6c1"),
  removed: hx("6c2"),
  svc: hx("6c3"), // removed, deleted by the service role
  held: hx("6c4"),
  bannedRemoved: hx("6c5"),
  bannedWomen: hx("6c6"),
  frozenWomen: hx("6c7"),
};
const CONV = hx("6d1");
const BANNED_CONV = hx("6d2");
const MSG = { live: hx("6e1"), removed: hx("6e2"), banned: hx("6e3") };
const REQ = hx("6e4");

let db: TestDb;
const as = (user: string, sql: string, params: unknown[] = []) => db.asUser(user, (q: Querier) => q.query(sql, params));
const raw = (sql: string, params: unknown[] = []) => db.raw.query(sql, params);

async function addMedia(id: string, post: string, uploader: string, cls: string): Promise<void> {
  const lv = cls === "removed" ? [null, null, null, null] : [cls === "contains_women" ? 1 : 0, 0, 0, 0];
  await raw(
    `insert into public.media_items (id, post_id, uploader_id, storage_path, classification, classified_at,
                                     sex_level, violence_level, religion_level, addictions_level)
     values ($1, $2, $3, $4, $5::media_classification, now(), $6, $7, $8, $9)`,
    [id, post, uploader, `${uploader}/${id}`, cls, ...lv]
  );
  await raw(`insert into storage.objects (bucket_id, name, owner) values ('media', $1, $2)`, [`${uploader}/${id}`, uploader]);
}

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  for (const id of [BANNED, FROZEN]) {
    await raw(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{"gender":"male"}')`, [id, `${id}@h.test`]);
  }
  for (const [p, a] of [[POST, author], [HELD_POST, author], [BANNED_POST, BANNED], [FROZEN_POST, FROZEN]] as const) {
    await insertPublicPost(db.raw, p, a, "snap");
  }
  await addMedia(M.plain, POST, author, "general");
  await addMedia(M.removed, POST, author, "removed");
  await addMedia(M.svc, POST, author, "removed");
  await addMedia(M.held, HELD_POST, author, "general");
  await addMedia(M.bannedRemoved, BANNED_POST, BANNED, "removed");
  await addMedia(M.bannedWomen, BANNED_POST, BANNED, "contains_women");
  await addMedia(M.frozenWomen, FROZEN_POST, FROZEN, "contains_women");
  await raw(`insert into moderation.legal_holds (post_id, reason, set_by) values ($1, 'minors', $2)`, [HELD_POST, STAFF.admin]);

  await raw(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3), ($4, $5, $3)`, [CONV, author, other, BANNED_CONV, BANNED]);
  await raw(
    `insert into public.messages (id, conversation_id, sender_id, text, removed_at)
     values ($1, $2, $3, 'live', null), ($4, $2, $3, 'gone', now()), ($5, $6, $7, 'banned', null)`,
    [MSG.live, CONV, author, MSG.removed, MSG.banned, BANNED_CONV, BANNED]
  );
  await raw(`insert into public.message_requests (id, sender_id, recipient_id, text) values ($1, $2, $3, 'hi')`, [REQ, BANNED, other]);
  await raw(`insert into public.follows (follower_id, followed_id) values ($1, $2)`, [BANNED, author]);
  await raw(`insert into public.post_likes (user_id, post_id) values ($1, $2)`, [BANNED, POST]);
  await raw(`insert into public.group_members (group_id, user_id) values ($1, $2)`, [GROUP2_ID, BANNED]);
  await raw(`update public.profiles set account_status = 'banned' where id = $1`, [BANNED]);
  await raw(`update public.profiles set account_status = 'frozen' where id = $1`, [FROZEN]);
});
afterAll(async () => {
  await db.close();
});

describe("H1: removed or held media cannot be deleted by a client", () => {
  // First: the row deletes below would otherwise hide a missing storage guard.
  it("refuses the owner's delete of held bytes in storage (removed bytes are already unreadable, so undeletable)", async () => {
    const names = [`${author}/${M.held}`, `${author}/${M.removed}`];
    await as(author, `delete from storage.objects where name = any($1)`, [names]);
    expect((await raw(`select 1 from storage.objects where name = any($1)`, [names])).rows).toHaveLength(2);
  });

  const refused: [string, string, string][] = [
    ["the removed media row", `delete from public.media_items where id = $1`, M.removed],
    ["the post carrying removed media (cascade)", `delete from public.posts where id = $1`, POST],
    ["media under a legal hold on its post", `delete from public.media_items where id = $1`, M.held],
  ];
  for (const [label, sql, id] of refused) {
    it(`refuses ${label}`, async () => {
      await expect(as(author, sql, [id])).rejects.toThrow(/retained by moderation/);
    });
  }

  it("a plain row is deletable and queued; a service-role delete of a removed row keeps its bytes", async () => {
    await as(author, `delete from public.media_items where id = $1`, [M.plain]);
    await db.asService((q) => q.query(`delete from public.media_items where id = $1`, [M.svc]));
    const { rows } = await raw(`select storage_path from moderation.orphaned_objects where storage_path = any($1)`, [
      [`${author}/${M.plain}`, `${author}/${M.svc}`],
    ]);
    expect(rows).toEqual([{ storage_path: `${author}/${M.plain}` }]);
  });
});

describe("M2 + M3: a banned user's or a staff session reads no app row", () => {
  const RELATIONS = [
    "posts", "comments", "media_items", "profiles", "messages", "conversations", "message_requests",
    "follows", "post_likes", "comment_likes", "post_saves", "groups", "group_members", "family_spaces",
    "family_space_members", "post_audiences", "polls", "poll_options", "post_tags", "blocks", "user_mutes",
    "filter_settings", "suggestion_feedback", "reports", "media_items_visible", "profiles_visible",
  ];
  const count = (run: (fn: (q: Querier) => Promise<{ rows: { n: number }[] }>) => Promise<{ rows: { n: number }[] }>) =>
    Promise.all(RELATIONS.map(async (t) => [t, (await run((q) => q.query<{ n: number }>(`select count(*)::int as n from public.${t}`))).rows[0]!.n] as const));

  it("control: an active user reads posts, profiles and own rows", async () => {
    const seen = Object.fromEntries(await count((fn) => db.asUser(author, fn)));
    for (const t of ["posts", "profiles", "media_items", "messages", "groups"]) expect(seen[t], t).toBeGreaterThan(0);
  });
  it("banned user", async () => {
    for (const [t, n] of await count((fn) => db.asUser(BANNED, fn))) expect(n, t).toBe(0);
  });
  it("staff (aal2 admin)", async () => {
    for (const [t, n] of await count((fn) => db.asStaff(STAFF.admin, fn))) expect(n, t).toBe(0);
  });
});

it("M4: a removed message is hidden from both parties; a banned sender's message and request from the recipient", async () => {
  for (const viewer of [author, other]) {
    const { rows } = await as(viewer, `select id from public.messages where id = any($1)`, [Object.values(MSG)]);
    expect(rows, viewer).toEqual([{ id: MSG.live }]);
  }
  expect((await as(other, `select id from public.message_requests where id = $1`, [REQ])).rows).toHaveLength(0);
});

it("M6: a client cannot set blurred_storage_path on insert", async () => {
  await expect(
    as(author, `insert into public.media_items (post_id, uploader_id, storage_path, blurred_storage_path) values ($1, $2, $3, $4)`, [
      HELD_POST,
      author,
      `${author}/new`,
      `${author}/someone-elses-derivative`, // own prefix: the 0013 insert policy allowed this
    ])
  ).rejects.toThrow(/row-level security/);
});

describe("L1: appeal_classification", () => {
  const cases: [string, string, string, RegExp | null][] = [
    ["an active uploader appeals a removal", author, M.removed, null],
    ["a banned uploader appeals a removal", BANNED, M.bannedRemoved, null],
    ["a banned uploader cannot appeal anything else", BANNED, M.bannedWomen, /account restricted/],
    ["an inactive (frozen) uploader cannot appeal", FROZEN, M.frozenWomen, /account restricted/],
  ];
  for (const [label, user, media, err] of cases) {
    it(label, async () => {
      const call = as(user, `select public.appeal_classification($1, 'n') as id`, [media]);
      if (err) return void (await expect(call).rejects.toThrow(err));
      await call;
      const { rows } = await raw(`select reason, lane from moderation.review_queue where media_item_id = $1`, [media]);
      expect(rows).toEqual([{ reason: "ai_classification_appeal", lane: "images" }]);
    });
  }

  it("is idempotent while open, and a resolved appeal does not block a new one", async () => {
    const appeal = async () => (await as(author, `select public.appeal_classification($1) as id`, [M.removed])).rows[0] as { id: string };
    const first = await appeal();
    expect(await appeal()).toEqual(first);
    await raw(`update moderation.classification_appeals set status = 'upheld' where id = $1`, [first.id]);
    expect((await appeal()).id).not.toBe(first.id);
  });
});

describe("L2 + L3: grants", () => {
  // [function, authenticated may execute]; anon may execute none.
  const FNS: [string, boolean][] = [
    ["public.follower_count(uuid)", true],
    ["public.following_count(uuid)", true],
    ["public.group_member_count(uuid)", true],
    ["public.appeal_classification(uuid, text)", true],
    ["visibility.avatar_permitted(uuid)", true],
    ["visibility.viewer_follows(uuid)", true],
    ["visibility.viewer_in_group(uuid)", true],
    ["visibility.viewer_in_family_space(uuid)", true],
    ["visibility.is_blocked_with(uuid)", true],
    ["visibility.viewer_hides_women()", true],
    ["visibility.viewer_filters_avatars()", true],
    ["visibility.is_banned(uuid)", false],
  ];
  for (const [fn, authed] of FNS) {
    it(fn, async () => {
      const priv = async (role: string) =>
        (await raw(`select has_function_privilege($1, $2, 'execute') as ok`, [role, fn])).rows[0] as { ok: boolean };
      expect(await priv("anon")).toEqual({ ok: false });
      expect(await priv("authenticated")).toEqual({ ok: authed });
    });
  }

  it("staff.require is volatile (a call whose result is unused is never skipped)", async () => {
    const { rows } = await raw(`select provolatile from pg_proc where oid = 'staff.require(staff.staff_role)'::regprocedure`);
    expect(rows).toEqual([{ provolatile: "v" }]);
  });
});

it("L6: the avatar must be the owner's own media", async () => {
  await expect(
    as(author, `update public.profiles set avatar_media_id = $2 where id = $1`, [author, USER.femaleDefault.avatar!.id])
  ).rejects.toThrow(/own media/);
});

it("L7: a penalized user reads their action but not the staff ids", async () => {
  await raw(
    `insert into public.moderation_actions (target_user_id, decided_by_moderator_id, reason, rule_violated, penalty_type)
     values ($1, $2, 'r', 'rule', 'warning')`,
    [author, STAFF.admin]
  );
  expect((await as(author, `select id, penalty_type from public.moderation_actions`)).rows).toHaveLength(1);
  await expect(as(author, `select decided_by_moderator_id from public.moderation_actions`)).rejects.toThrow(/permission denied/);
  await expect(as(author, `select appeal_decided_by_moderator_id from public.moderation_actions`)).rejects.toThrow(/permission denied/);
});

describe("C: a conduct case outlives its content", () => {
  it("keeps a text snapshot taken at creation, and survives the content's deletion", async () => {
    const SNAP = hx("6f1");
    await insertPublicPost(db.raw, SNAP, other, "evidence text");
    await as(author, `insert into public.reports (reporter_id, target_type, target_id, category) values ($1, 'post', $2, 'spam')`, [author, SNAP]);
    await as(other, `delete from public.posts where id = $1`, [SNAP]);
    const { rows } = await raw(
      `select post_id, content_snapshot - 'created_at' as snap, content_snapshot ? 'created_at' as dated
         from moderation.conduct_cases where subject_user_id = $1 and report_category = 'spam'`,
      [other]
    );
    expect(rows).toEqual([{ post_id: null, snap: { kind: "post", text: "evidence text", author_id: other }, dated: true }]);
  });

  it("the purge drops resolved snapshots after the hold, unless a legal hold covers the subject", async () => {
    const held = USER.maleUnfiltered.id;
    await raw(`insert into moderation.legal_holds (user_id, reason, set_by) values ($1, 'x', $2)`, [held, STAFF.admin]);
    const add = async (subject: string, days: number): Promise<string> =>
      ((
        await raw(
          `insert into moderation.conduct_cases (kind, status, subject_user_id, content_snapshot, resolved_at)
           values ('report', 'resolved', $1, '{"kind":"post"}', now() - make_interval(days => $2)) returning id`,
          [subject, days]
        )
      ).rows[0] as { id: string }).id;
    const [old, recent, onHold] = [await add(other, 100), await add(other, 10), await add(held, 100)];
    await db.asService((q) => q.query(`select moderation.purge_removed_media()`));
    const { rows } = await raw(`select id, content_snapshot is not null as kept from moderation.conduct_cases where id = any($1)`, [[old, recent, onHold]]);
    expect(Object.fromEntries(rows.map((r) => [(r as { id: string }).id, (r as { kept: boolean }).kept]))).toEqual({
      [old]: false,
      [recent]: true,
      [onHold]: true,
    });
  });
});
