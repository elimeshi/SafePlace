/**
 * Migration 20261122100360_hardening_followups (review of Task 6b). A hold is
 * never disclosed to its subject and never makes a user's delete fail: held or
 * removed media is detached, held content is kept out of sight, and the purge
 * deletes both once no hold covers them. Parity rows for kept content and
 * media of a gone parent are in removed-content.parity; unsend in
 * enforcement.parity.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type Querier, type TestDb } from "../harness";
import { GROUP_ID, USER, insertPublicPost, seedFixtures } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;
const author = USER.author.id;
const other = USER.maleFiltered.id;
const heldUser = USER.maleUnfiltered.id; // under a user-level legal hold

let db: TestDb;
const as = (user: string, sql: string, params: unknown[] = []) => db.asUser(user, (q: Querier) => q.query(sql, params));
const raw = (sql: string, params: unknown[] = []) => db.raw.query(sql, params);
const hold = (col: string, id: string) =>
  raw(`insert into moderation.legal_holds (${col}, reason, set_by) values ($1, 'x', $2)`, [id, STAFF.admin]);
const comment = (id: string, post: string, by: string, parent: string | null = null) =>
  raw(`insert into public.comments (id, post_id, author_id, text, parent_comment_id) values ($1, $2, $3, 'c', $4)`, [id, post, by, parent]);
async function media(id: string, post: string, by: string, cls: "general" | "removed"): Promise<void> {
  const lv = cls === "removed" ? [null, null, null, null] : [0, 0, 0, 0];
  await raw(
    `insert into public.media_items (id, post_id, uploader_id, storage_path, classification, classified_at,
                                     sex_level, violence_level, religion_level, addictions_level)
     values ($1, $2, $3, $4, $5::media_classification, now(), $6, $7, $8, $9)`,
    [id, post, by, `${by}/${id}`, cls, ...lv]
  );
}

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  await hold("user_id", heldUser);
});
afterAll(async () => {
  await db.close();
});

describe("1a: a client's delete of removed or held media detaches it, silently", () => {
  const D = { draft: hx("ca1"), post: hx("ca2"), removed: hx("ca3"), flagged: hx("ca4"), held: hx("ca5") };
  beforeAll(async () => {
    await raw(`insert into public.posts (id, author_id, text, status) values ($1, $2, 'd', 'draft')`, [D.draft, author]);
    await insertPublicPost(db.raw, D.post, heldUser, "p");
    await media(D.removed, D.draft, author, "removed"); // the compose "remove media" on a dedupe-removed attachment
    await media(D.flagged, D.draft, author, "removed");
    await media(D.held, D.post, heldUser, "general"); // held through its uploader
  });
  const cases: [string, string, string, boolean][] = [
    ["removed media on a draft", author, D.removed, false],
    ["removed media, with the purge flag set by the client", author, D.flagged, true],
    ["media held through its uploader", heldUser, D.held, false],
  ];
  for (const [label, user, id, setFlag] of cases) {
    it(label, async () => {
      await db.asUser(user, async (q) => {
        if (setFlag) await q.query(`select set_config('moderation.purge_removed_media', 'on', true)`);
        await q.query(`delete from public.media_items where id = $1`, [id]);
      });
      const { rows } = await raw(
        `select num_nonnulls(post_id, comment_id, message_id, profile_id) as parents, detached_at is not null as detached
           from public.media_items where id = $1`,
        [id]
      );
      expect(rows).toEqual([{ parents: 0, detached: true }]);
      expect((await raw(`select 1 from moderation.orphaned_objects where storage_path = $1`, [`${user}/${id}`])).rows).toHaveLength(0);
      expect((await as(user, `select 1 from public.media_items_visible where id = $1`, [id])).rows).toHaveLength(0);
    });
  }
});

describe("1b + 1c: deleting held content keeps it out of sight; the purge takes it once released", () => {
  const P = {
    held: hx("cb1"), // post under a post hold
    withHeldComment: hx("cb2"), // someone's held comment under it
    heldAuthor: hx("cb3"), // by the held user
    commentsHost: hx("cb4"),
    heldDraft: hx("cb5"),
    plainDraft: hx("cb6"),
  };
  const C = { held: hx("cc1"), parent: hx("cc2"), heldReply: hx("cc3") };
  const M = hx("cd1"); // general media on the held post

  beforeAll(async () => {
    for (const [id, by] of [[P.held, author], [P.withHeldComment, author], [P.heldAuthor, heldUser], [P.commentsHost, other]] as const) {
      await insertPublicPost(db.raw, id, by, "p");
    }
    await media(M, P.held, author, "general");
    await comment(C.held, P.withHeldComment, other);
    await comment(C.parent, P.commentsHost, author);
    await comment(C.heldReply, P.commentsHost, other, C.parent);
    for (const d of [P.heldDraft, P.plainDraft]) {
      await raw(`insert into public.posts (id, author_id, text, status, created_at) values ($1, $2, 'd', 'draft', now() - interval '2 days')`, [d, author]);
    }
    await hold("post_id", P.held);
    await hold("post_id", P.heldDraft);
    await hold("comment_id", C.held);
    await hold("comment_id", C.heldReply);
  });

  const kept = (table: string, id: string) =>
    raw(`select deleted_by_owner_at is not null as kept from public.${table} where id = $1`, [id]).then((r) => r.rows);

  const cases: [string, string, string, string, string[]][] = [
    ["a post under a hold", author, "posts", P.held, []],
    ["a post with someone's held comment under it", author, "posts", P.withHeldComment, []],
    ["a post by a held user", heldUser, "posts", P.heldAuthor, []],
    ["a comment whose reply is held (the reply goes with it)", author, "comments", C.parent, [C.heldReply]],
  ];
  for (const [label, user, table, id, alsoKept] of cases) {
    it(label, async () => {
      await as(user, `delete from public.${table} where id = $1`, [id]);
      for (const x of [id, ...alsoKept]) expect(await kept(table, x), x).toEqual([{ kept: true }]);
      for (const viewer of [user, other]) {
        expect((await as(viewer, `select 1 from public.${table} where id = $1`, [id])).rows, viewer).toHaveLength(0);
      }
    });
  }

  it("the kept post's media is hidden from its uploader too", async () => {
    for (const rel of ["media_items", "media_items_visible"]) {
      expect((await as(author, `select 1 from public.${rel} where id = $1`, [M])).rows, rel).toHaveLength(0);
    }
  });

  it("the draft cleanup keeps a held draft and deletes the rest", async () => {
    await db.asService((q) => q.query(`select public.purge_abandoned_drafts()`));
    expect(await kept("posts", P.heldDraft)).toEqual([{ kept: true }]);
    expect(await kept("posts", P.plainDraft)).toEqual([]);
  });

  it("a cascade from an unbuilt flow (account deletion) raises instead of leaving a dangling row", async () => {
    const cases: [string, (u: string, post: string) => Promise<unknown>, RegExp][] = [
      ["a held post", (_u, post) => hold("post_id", post), /content is retained by moderation/],
      ["removed media", (u, post) => media(hx("ce9"), post, u, "removed"), /media is retained by moderation/],
    ];
    for (const [i, [label, setup, err]] of cases.entries()) {
      const [u, post] = [hx(`c9a${i}`), hx(`c9b${i}`)];
      await raw(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{"gender":"male"}')`, [u, `${u}@f.test`]);
      await insertPublicPost(db.raw, post, u, "p");
      await setup(u, post);
      await expect(raw(`delete from auth.users where id = $1`, [u]), label).rejects.toThrow(err);
    }
  });

  it("the purge deletes kept content once no hold covers it", async () => {
    const purge = () => db.asService((q) => q.query(`select moderation.purge_removed_media()`));
    await purge();
    expect(await kept("posts", P.held)).toEqual([{ kept: true }]);
    await raw(`update moderation.legal_holds set released_at = now(), released_by = $1 where post_id = $2`, [STAFF.senior, P.held]);
    await purge();
    expect(await kept("posts", P.held)).toEqual([]);
    expect(await kept("posts", P.heldDraft)).toEqual([{ kept: true }]);
  });
});

it("2: one appeal per appealed decision", async () => {
  const post = hx("ce1");
  const m = hx("ce2");
  await insertPublicPost(db.raw, post, author, "p");
  await raw(
    `insert into public.media_items (id, post_id, uploader_id, storage_path, classification, classified_at, sex_level, violence_level, religion_level, addictions_level)
     values ($1, $2, $3, $4, 'contains_women', now(), 1, 0, 0, 0)`,
    [m, post, author, `${author}/${m}`]
  );
  const appeal = async () => ((await as(author, `select public.appeal_classification($1) as id`, [m])).rows[0] as { id: string }).id;
  const tasks = async () => ((await raw(`select count(*)::int as n from moderation.review_queue where media_item_id = $1`, [m])).rows[0] as { n: number }).n;

  const onAi = await appeal();
  await raw(`update moderation.classification_appeals set status = 'upheld' where id = $1`, [onAi]);
  expect(await appeal(), "the same (AI) decision, resolved").toBe(onAi);
  await raw(`insert into moderation.media_decisions (media_item_id, reviewer_id, prohibited_group) values ($1, $2, 'sex')`, [m, STAFF.reviewer]);
  await raw(`update public.media_items set classification = 'removed' where id = $1`, [m]);
  const onRemoval = await appeal();
  expect(onRemoval, "a new decision may be appealed").not.toBe(onAi);
  expect(await appeal()).toBe(onRemoval);
  expect(await tasks()).toBe(2);
});

it("5: counts answer app readers only", async () => {
  const banned = hx("cf1");
  await raw(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'b@f.test', '{"gender":"male"}')`, [banned]);
  await raw(`update public.profiles set account_status = 'banned' where id = $1`, [banned]);
  await raw(`insert into public.follows (follower_id, followed_id) values ($1, $2) on conflict do nothing`, [other, author]);
  const sql = `select public.follower_count($1) as f, public.group_member_count($2) as g`;
  const control = (await as(other, sql, [author, GROUP_ID])).rows[0] as { f: number; g: number };
  expect(control.f).toBeGreaterThan(0);
  expect(control.g).toBeGreaterThan(0);
  for (const [who, run] of [
    ["banned", () => as(banned, sql, [author, GROUP_ID])],
    ["staff", () => db.asStaff(STAFF.admin, (q) => q.query(sql, [author, GROUP_ID]))],
  ] as const) {
    expect((await run()).rows, who).toEqual([{ f: 0, g: 0 }]);
  }
});

it("7: no moderation function is executable by a client role; no console or staff function by anon or PUBLIC", async () => {
  const { rows } = await raw(`
    select n.nspname || '.' || p.proname as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'moderation' and (has_function_privilege('anon', p.oid, 'execute')
                                          or has_function_privilege('authenticated', p.oid, 'execute')))
        or (n.nspname in ('console', 'staff') and (has_function_privilege('anon', p.oid, 'execute')
                                       or exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                                                   where a.grantee = 0)))`);
  expect(rows).toEqual([]);
});
