/**
 * Console review API (Phase 8 plan §3.3, §4.2; ADRs 0021, 0025): role and
 * session gates, the derived claim lock, skips, media signing under a claim,
 * SHA-256 propagation, prohibited verdicts, two pairs of eyes, the audit
 * trail, and review_get parity with reviewerTaskView.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reviewerTaskView, type AiAnswerMode, type CommentOn, type ContextKind } from "@safeplace/visibility-policy";
import { createTestDb, type Querier, type TestDb } from "../harness";
import { insertPublicPost, MEDIA, seedFixtures, USER } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

let db: TestDb;
const author = USER.author;
const other = USER.maleFiltered;
const GONE = "00000000-0000-0000-0000-0000000005af";
const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;
const AI = { sex: 1, violence: 0, religion: 0, addictions: 0 };

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  await db.raw.query(`insert into auth.users (id, email, raw_app_meta_data) values ($1, 'gone@staff.test', '{"staff":true}')`, [GONE]);
  await db.raw.query(`insert into staff.members (user_id, display_name, role, active) values ($1, 'gone', 'reviewer', false)`, [GONE]);
  // Admins work in session "s1" (the harness default) after the warning.
  for (const a of [STAFF.admin, STAFF.senior]) await db.asStaff(a, (q) => q.query(`select console.review_enter()`));
});
afterAll(async () => {
  await db.close();
});

let seq = 0;
/** A pending_review media on a fresh public post, mirrored to storage, with an open AI task. */
async function newTask(opts: { sha?: string; uploader?: string; reason?: string; post?: string } = {}) {
  seq += 1;
  const n = String(seq).padStart(2, "0");
  const [post, media, uploader] = [opts.post ?? hx(`7e${n}`), hx(`7f${n}`), opts.uploader ?? author.id];
  if (!opts.post) await insertPublicPost(db.raw, post, uploader, `text ${n}`);
  await db.raw.query(
    `insert into public.media_items (id, post_id, uploader_id, storage_path, classification, content_sha256)
     values ($1, $2, $3, $4, 'pending_review', $5)`,
    [media, post, uploader, `media/${media}`, opts.sha ?? null]
  );
  await db.raw.query(`insert into storage.objects (bucket_id, name, owner) values ('media', $1, $2)`, [`media/${media}`, uploader]);
  const { rows } = await db.raw.query<{ id: string }>(
    `insert into moderation.review_queue (reason, media_item_id, post_id, subject_user_id, ai_levels)
     values ($1, $2, $3, $4, $5) returning id`,
    [opts.reason ?? "ai_medium_confidence", media, post, uploader, JSON.stringify(AI)]
  );
  return { task: rows[0]!.id, media, post, path: `media/${media}` };
}

const run = <T = Record<string, unknown>>(who: string, sql: string, params: unknown[] = [], sessionId?: string) =>
  db.asStaff(who, (q: Querier) => q.query<T>(sql, params), { sessionId }).then((r) => r.rows);
const one = async (who: string, sql: string, params: unknown[] = []) => Object.values((await run(who, sql, params))[0]!)[0];
const listIds = async (who: string, includeStuck = true) =>
  (await run<{ id: string }>(who, `select id from console.review_list(null, $1)`, [includeStuck])).map((r) => r.id);
const LEVELS = (sex: number) => JSON.stringify({ levels: { sex, violence: 0, religion: 0, addictions: 0 } });

describe("gates", () => {
  const list = `select count(*) from console.review_list()`;
  it.each([
    ["an app user", () => db.asUser(author.id, (q) => q.query(list)), /staff access denied/],
    ["anon", () => db.asAnon((q) => q.query(list)), /permission denied for schema console/],
    ["a reviewer at aal1", () => db.asStaff(STAFF.reviewer, (q) => q.query(list), { aal: "aal1" }), /staff access denied/],
    ["a deactivated reviewer", () => db.asStaff(GONE, (q) => q.query(list)), /staff access denied/],
    ["an admin in a session without review_enter", () => run(STAFF.admin, list, [], "s2"), /review area not entered/],
    ["a reviewer calling review_enter", () => run(STAFF.reviewer, `select console.review_enter()`), /staff access denied/],
  ])("refuses %s", async (_, call, err) => {
    await expect(call()).rejects.toThrow(err);
  });

  it.each([STAFF.reviewer, STAFF.admin, STAFF.senior])("lets %s in (admins after review_enter)", async (who) => {
    await expect(run(who, list)).resolves.toHaveLength(1);
  });
});

describe("console.me()", () => {
  const me = (run: () => Promise<{ rows: { me: unknown }[] }>) => run().then((r) => r.rows[0]!.me);
  it.each([
    ["an app user", () => db.asUser(author.id, (q) => q.query(`select console.me() as me`)), { role: null, active: false, aal: null, review_entered: false }],
    ["staff at aal1", () => db.asStaff(STAFF.reviewer, (q) => q.query(`select console.me() as me`), { aal: "aal1" }),
      { role: "reviewer", active: true, aal: "aal1", review_entered: false, display_name: "reviewer" }],
    ["a deactivated member", () => db.asStaff(GONE, (q) => q.query(`select console.me() as me`)),
      { role: "reviewer", active: false, aal: "aal2", review_entered: false, display_name: "gone" }],
    ["an admin who entered this session", () => db.asStaff(STAFF.admin, (q) => q.query(`select console.me() as me`)),
      { role: "admin", active: true, aal: "aal2", review_entered: true, display_name: "admin" }],
    ["an admin in a new session", () => db.asStaff(STAFF.admin, (q) => q.query(`select console.me() as me`), { sessionId: "s9" }),
      { role: "admin", active: true, aal: "aal2", review_entered: false, display_name: "admin" }],
  ])("%s", async (_, call, expected) => {
    expect(await me(call as () => Promise<{ rows: { me: unknown }[] }>)).toEqual(expected);
  });
});

describe("claim, skip and media tickets", () => {
  it("a claim locks for claim_minutes; an expired claim is claimable again", async () => {
    const t = await newTask();
    const until = new Date((await one(STAFF.reviewer, `select console.review_claim($1)`, [t.task])) as string);
    expect(Math.round((until.getTime() - Date.now()) / 60_000)).toBe(10);
    await expect(run(STAFF.reviewer2, `select console.review_claim($1)`, [t.task])).rejects.toThrow(/claimed by someone else/);
    await db.raw.query(`update moderation.review_queue set claimed_until = now() - interval '1 second' where id = $1`, [t.task]);
    await expect(run(STAFF.reviewer, `select console.review_get($1)`, [t.task])).rejects.toThrow(/no active claim/);
    await expect(run(STAFF.reviewer2, `select console.review_claim($1)`, [t.task])).resolves.toHaveLength(1);
  });

  it("a skip hides the task from the skipper; the second skip marks it stuck", async () => {
    const t = await newTask();
    await run(STAFF.reviewer, `select console.review_claim($1)`, [t.task]);
    await expect(run(STAFF.reviewer, `select console.review_skip($1, 'nope')`, [t.task])).rejects.toThrow(/invalid skip reason/);
    expect(await one(STAFF.reviewer, `select console.review_skip($1, 'cannot_view')`, [t.task])).toBe(false);
    expect(await listIds(STAFF.reviewer)).not.toContain(t.task);
    await expect(run(STAFF.reviewer, `select console.review_claim($1)`, [t.task])).rejects.toThrow(/you skipped/);
    await run(STAFF.reviewer2, `select console.review_claim($1)`, [t.task]);
    expect(await one(STAFF.reviewer2, `select console.review_skip($1, 'need_other_opinion')`, [t.task])).toBe(true);
    expect(await listIds(STAFF.senior)).toContain(t.task);
    expect(await listIds(STAFF.senior, false)).not.toContain(t.task);
  });

  it("a media ticket needs the caller's active claim and redeems only while it holds", async () => {
    const t = await newTask();
    const ticket = (media = t.media) => one(STAFF.reviewer, `select console.review_media_ticket($1, $2)`, [t.task, media]) as Promise<string>;
    const redeem = (k: string) =>
      db.asService((q) => q.query(`select * from moderation.redeem_review_media_ticket($1)`, [k])).then((r) => r.rows);
    await expect(ticket()).rejects.toThrow(/no active claim/);
    await run(STAFF.reviewer, `select console.review_claim($1)`, [t.task]);
    await expect(ticket(MEDIA[0]!.mediaId)).rejects.toThrow(/not in your claim/);
    const k = await ticket();
    expect(await redeem(k)).toEqual([{ storage_path: t.path, content_type: null }]);
    expect(await redeem(k)).toHaveLength(1); // reusable until expiry: an <img> may refetch
    await expect(run(STAFF.reviewer, `select * from moderation.redeem_review_media_ticket($1)`, [k])).rejects.toThrow(/permission denied/);

    const breakers: [string, string, string][] = [
      ["expired ticket", `update moderation.review_media_tickets set expires_at = now() where staff_user_id = $1`, ""],
      ["expired claim", `update moderation.review_queue set claimed_until = now() where claimed_by = $1`,
        `update moderation.review_queue set claimed_until = now() + interval '5 minutes' where claimed_by = $1`],
      ["deactivated", `update staff.members set active = false where user_id = $1`, `update staff.members set active = true where user_id = $1`],
    ];
    for (const [, breakSql, restore] of breakers) {
      const fresh = await ticket();
      await db.raw.query(breakSql, [STAFF.reviewer]);
      expect(await redeem(fresh)).toEqual([]);
      if (restore) await db.raw.query(restore, [STAFF.reviewer]);
    }
  });
});

describe("decide", () => {
  const decisions = (media: string[]) =>
    db.raw.query<{ media_item_id: string; propagated: boolean }>(
      `select media_item_id, propagated_from is not null as propagated from moderation.media_decisions where media_item_id = any($1)`,
      [media]
    );

  it("levels propagate to 2 SHA-256 copies and close the copies' open tasks", async () => {
    const [a, b, c] = [await newTask({ sha: "s1" }), await newTask({ sha: "s1", uploader: other.id }), await newTask({ sha: "s1" })];
    await db.raw.query(`update moderation.review_queue set status = 'resolved' where id = $1`, [c.task]);
    await run(STAFF.reviewer, `select console.review_claim($1)`, [a.task]);
    const out = (await one(STAFF.reviewer, `select console.review_decide($1, $2)`, [a.task, LEVELS(1)])) as Record<string, unknown>;
    expect(out).toMatchObject({ copies: 2, ai_levels: AI });
    const { rows: media } = await db.raw.query(
      `select classification, sex_level from public.media_items where id = any($1)`,
      [[a.media, b.media, c.media]]
    );
    expect(media).toEqual(Array(3).fill({ classification: "contains_women", sex_level: 1 }));
    expect((await decisions([a.media, b.media, c.media])).rows.filter((r) => r.propagated)).toHaveLength(2);
    const { rows: tasks } = await db.raw.query(`select status, resolution from moderation.review_queue where id = $1`, [b.task]);
    expect(tasks[0]).toEqual({ status: "resolved", resolution: "propagated" });
  });

  it("a prohibited verdict removes every copy and opens a case for this task's uploader only", async () => {
    const [a, b] = [await newTask({ sha: "s2" }), await newTask({ sha: "s2", uploader: other.id })];
    await run(STAFF.reviewer, `select console.review_claim($1)`, [a.task]);
    await expect(run(STAFF.reviewer, `select console.review_decide($1, '{"prohibited":"addictions"}')`, [a.task])).rejects.toThrow(/decision must be/);
    const out = (await one(STAFF.reviewer, `select console.review_decide($1, '{"prohibited":"violence"}')`, [a.task])) as { decision_id: string };
    const { rows: media } = await db.raw.query(`select classification from public.media_items where id = any($1)`, [[a.media, b.media]]);
    expect(media).toEqual([{ classification: "removed" }, { classification: "removed" }]);
    const { rows: cases } = await db.raw.query(
      `select kind, subject_user_id from moderation.conduct_cases where media_decision_id in
         (select id from moderation.media_decisions where media_item_id = any($1))`,
      [[a.media, b.media]]
    );
    expect(cases).toEqual([{ kind: "prohibited_media", subject_user_id: author.id }]);
    expect(out.decision_id).toBeTruthy();
  });

  it("two pairs of eyes: the decider cannot take the appeal of their decision", async () => {
    const t = await newTask();
    await run(STAFF.reviewer, `select console.review_claim($1)`, [t.task]);
    await run(STAFF.reviewer, `select console.review_decide($1, $2)`, [t.task, LEVELS(1)]);
    await db.asUser(author.id, (q) => q.query(`select public.appeal_classification($1, 'a mannequin')`, [t.media]));
    const { rows } = await db.raw.query<{ id: string }>(
      `select id from moderation.review_queue where media_item_id = $1 and reason = 'ai_classification_appeal'`,
      [t.media]
    );
    const appeal = rows[0]!.id;
    expect(await listIds(STAFF.reviewer)).not.toContain(appeal);
    await expect(run(STAFF.reviewer, `select console.review_claim($1)`, [appeal])).rejects.toThrow(/two pairs of eyes/);
    await run(STAFF.reviewer2, `select console.review_claim($1)`, [appeal]);
    expect(await one(STAFF.reviewer2, `select console.review_get($1)->>'uploaderNote'`, [appeal])).toBe("a mannequin");
    await run(STAFF.reviewer2, `select console.review_decide($1, $2)`, [appeal, LEVELS(0)]);
    const hist = await run<{ task_id: string; appeal_state: string }>(STAFF.reviewer, `select task_id, appeal_state from console.review_my_history()`);
    expect(hist.find((h) => h.task_id === t.task)?.appeal_state).toBe("changed");
  });
});

describe("tasks grouped by parent content", () => {
  it("lists a 3-image post as one row, claims the siblings the caller may take, and reports their states", async () => {
    const first = await newTask();
    const [second, third] = [await newTask({ post: first.post }), await newTask({ post: first.post })];
    const ids = [first.task, second.task, third.task];
    expect(await run(STAFF.reviewer, `select id, media_count, media_open from console.review_list() where id = any($1)`, [ids]))
      .toEqual([{ id: first.task, media_count: 3, media_open: 3 }]);

    await db.raw.query(`update moderation.review_queue set claimed_by = $1, claimed_until = now() + interval '5 minutes' where id = $2`, [STAFF.reviewer2, third.task]);
    await run(STAFF.reviewer, `select console.review_claim($1)`, [first.task]);
    await run(STAFF.reviewer, `select console.review_decide($1, $2)`, [first.task, LEVELS(0)]);
    expect(await one(STAFF.reviewer, `select console.review_get($1)->'siblings'`, [second.task])).toEqual([
      { taskId: null, mediaId: first.media, position: 1, state: "decided" },
      { taskId: second.task, mediaId: second.media, position: 2, state: "mine" },
      { taskId: null, mediaId: third.media, position: 3, state: "unavailable" },
    ]);
    // reviewer2 lets go of image 3: the holder sees it claimable and picks it up by re-claiming.
    await db.raw.query(`update moderation.review_queue set claimed_by = null, claimed_until = null where id = $1`, [third.task]);
    const state3 = () => one(STAFF.reviewer, `select console.review_get($1)->'siblings'->2->>'state'`, [second.task]);
    expect(await one(STAFF.reviewer, `select console.review_get($1)->'siblings'->2`, [second.task]))
      .toEqual({ taskId: third.task, mediaId: third.media, position: 3, state: "claimable" });
    await run(STAFF.reviewer, `select console.review_claim($1)`, [second.task]);
    expect(await state3()).toBe("mine");
    await run(STAFF.reviewer, `select console.review_release($1)`, [second.task]);
    const { rows } = await db.raw.query(`select count(*)::int as n from moderation.review_queue where id = any($1) and status <> 'resolved' and claimed_by is not null`, [ids]);
    expect(rows[0]).toEqual({ n: 0 });
  });
});

it("every call writes one audit row", async () => {
  const t = await newTask();
  const steps: [string, string, unknown[]][] = [
    ["review.list", `select count(*) from console.review_list()`, []],
    ["review.claim", `select console.review_claim($1)`, [t.task]],
    ["review.get", `select console.review_get($1)`, [t.task]],
    ["review.media_open", `select console.review_media_ticket($1, $2)`, [t.task, t.media]],
    ["review.reveal", `select console.review_log_reveal($1, $2, 'reveal')`, [t.task, t.media]],
    ["review.colour", `select console.review_log_reveal($1, $2, 'colour')`, [t.task, t.media]],
    ["review.release", `select console.review_release($1)`, [t.task]],
    ["review.claim", `select console.review_claim($1)`, [t.task]],
    ["review.decide", `select console.review_decide($1, $2)`, [t.task, LEVELS(0)]],
    ["review.history", `select count(*) from console.review_my_history()`, []],
  ];
  const actions = async () =>
    (await db.raw.query<{ action: string }>(`select action from moderation.audit_log where actor_id = $1 order by id`, [STAFF.senior])).rows.map((r) => r.action);
  for (const [action, sql, params] of steps) {
    const before = await actions();
    await run(STAFF.senior, sql, params);
    expect(await actions()).toEqual([...before, action]);
  }
});

describe("security review regressions", () => {
  const cls = async (m: string) =>
    (await db.raw.query<{ c: string }>(`select classification as c from public.media_items where id = $1`, [m])).rows[0]!.c;
  const decide = async (who: string, task: string, decision: string) => {
    await run(who, `select console.review_claim($1)`, [task]);
    await run(who, `select console.review_decide($1, $2)`, [task, decision]);
  };
  const appealOf = async (media: string) => {
    await db.asUser(author.id, (q) => q.query(`select public.appeal_classification($1, 'x')`, [media]));
    return (await db.raw.query<{ id: string }>(
      `select id from moderation.review_queue where media_item_id = $1 and reason = 'ai_classification_appeal'`, [media])).rows[0]!.id;
  };
  it.each<[string, () => Promise<void>]>([
    ["P1 an urgent task on image 3 lifts the group's lane and deadline", async () => {
      const a = await newTask();
      await newTask({ post: a.post });
      const c = await newTask({ post: a.post, reason: "user_report" });
      await db.raw.query(`update moderation.review_queue set lane = 'urgent', sla_due_at = now() where id = $1`, [c.task]);
      const rows = await run<{ id: string; lane: string; reason: string; media_open: number }>(
        STAFF.reviewer, `select id, lane, reason, media_open from console.review_list() where id = $1`, [a.task]);
      expect(rows).toEqual([{ id: a.task, lane: "urgent", reason: "user_report", media_open: 3 }]);
    }],
    ["P2 a levels decision on a re-upload leaves a removed copy removed", async () => {
      const a = await newTask({ sha: "p2" });
      await decide(STAFF.reviewer, a.task, `{"prohibited":"sex"}`);
      const b = await newTask({ sha: "p2" });
      await decide(STAFF.reviewer2, b.task, LEVELS(0));
      expect([await cls(a.media), await cls(b.media)]).toEqual(["removed", "general"]);
    }],
    ["P3 the original decider cannot undo an appeal's outcome through a copy", async () => {
      const a = await newTask({ sha: "p3" });
      await decide(STAFF.reviewer, a.task, LEVELS(1));
      await decide(STAFF.reviewer2, await appealOf(a.media), LEVELS(0));
      const b = await newTask({ sha: "p3", uploader: other.id });
      await expect(run(STAFF.reviewer, `select console.review_claim($1)`, [b.task])).rejects.toThrow(/two pairs of eyes/);
      expect(await listIds(STAFF.reviewer)).not.toContain(b.task);
    }],
    ["P4 review_log_reveal needs the caller's active claim", async () => {
      const a = await newTask();
      await expect(run(STAFF.reviewer2, `select console.review_log_reveal($1, $2, 'reveal')`, [a.task, a.media])).rejects.toThrow(/no active claim/);
    }],
  ])("%s", async (_, scenario) => scenario());

  it("the appeal of a removed item restores it and its removed copies", async () => {
    const [a, b] = [await newTask({ sha: "p5" }), await newTask({ sha: "p5", uploader: other.id })];
    await decide(STAFF.reviewer, a.task, `{"prohibited":"violence"}`);
    // Filed raw: appeal_classification accepts removed media from Task 6b on.
    const { rows } = await db.raw.query<{ id: string }>(
      `insert into moderation.review_queue (reason, media_item_id, post_id, subject_user_id) values ('ai_classification_appeal', $1, $2, $3) returning id`,
      [a.media, a.post, author.id]);
    await decide(STAFF.reviewer2, rows[0]!.id, LEVELS(0));
    expect([await cls(a.media), await cls(b.media)]).toEqual(["general", "general"]);
  });

  it("no console function is executable by PUBLIC or anon", async () => {
    const { rows } = await db.raw.query(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'console'
          and (p.proacl is null or has_function_privilege('anon', p.oid, 'execute')
               or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))`
    );
    expect(rows).toEqual([]);
  });
});

describe("review_get parity with reviewerTaskView", () => {
  const MSG_MEDIA = { mediaId: hx("7d01"), postId: null, uploaderId: author.id };
  beforeAll(async () => {
    await db.raw.query(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3)`, [hx("7d02"), author.id, other.id]);
    await db.raw.query(`insert into public.messages (id, conversation_id, sender_id, text) values ($1, $2, $3, 'post')`, [hx("7d03"), hx("7d02"), author.id]);
    await db.raw.query(
      `insert into public.media_items (id, message_id, uploader_id, storage_path, classification) values ($1, $2, $3, 'media/m', 'pending_review')`,
      [MSG_MEDIA.mediaId, hx("7d03"), author.id]
    );
  });
  const firstOf = (kind: string) =>
    kind === "message" ? MSG_MEDIA : MEDIA.find((m) => m.exposure[0]!.kind === kind && m.classification === "pending_review")!;
  /** A media on a fresh comment (text "post") under the first post of `kind`. */
  let comments = 0;
  const onComment = async (kind: string) => {
    comments += 1;
    const [comment, mediaId] = [hx(`7d1${comments}`), hx(`7d2${comments}`)];
    await db.raw.query(`insert into public.comments (id, post_id, author_id, text) values ($1, $2, $3, 'post')`, [comment, firstOf(kind).postId, author.id]);
    await db.raw.query(
      `insert into public.media_items (id, comment_id, uploader_id, storage_path, classification) values ($1, $2, $3, $4, 'pending_review')`,
      [mediaId, comment, author.id, `media/${mediaId}`]
    );
    return { mediaId, postId: null, uploaderId: author.id };
  };
  const cases: [string, ContextKind, string | null, boolean, CommentOn | null][] = [
    ["public", "public", null, false, null],
    ["followers_only", "followers", null, false, null],
    ["group", "group", "G", true, null],
    ["family_space", "family", null, false, null],
    ["message", "message", null, true, null], // text and reporter note withheld: the record carries them, the view and SQL do not
    ["comment:followers_only", "comment", null, true, "followers"],
    ["comment:family_space", "comment", null, false, "family"],
  ];
  for (const mode of ["blind", "shown"] as AiAnswerMode[]) {
    it.each(cases)(`%s post, mode ${mode}`, async (exposure, contextKind, groupName, reported, commentOn) => {
      await db.raw.query(`update moderation.moderation_config set ai_answer_mode = $1`, [mode]);
      const m = exposure.startsWith("comment:") ? await onComment(exposure.slice(8)) : firstOf(exposure);
      const { rows } = await db.raw.query<{ id: string }>(
        `insert into moderation.review_queue (reason, media_item_id, post_id, subject_user_id, ai_levels, reporter_id, report_category, reporter_note)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        reported
          ? ["user_report", m.mediaId, m.postId, m.uploaderId, null, other.id, "contains_women", "look"]
          : ["ai_medium_confidence", m.mediaId, m.postId, m.uploaderId, JSON.stringify(AI), null, null, null]
      );
      const id = rows[0]!.id;
      await run(STAFF.reviewer, `select console.review_claim($1)`, [id]);
      const out = (await one(STAFF.reviewer, `select console.review_get($1)`, [id])) as Record<string, unknown>;
      const view = reviewerTaskView(
        {
          id, reason: reported ? "user_report" : "ai_medium_confidence", contextKind, text: "post", groupName, commentOn,
          uploaderId: m.uploaderId, reporterId: reported ? other.id : null, reportCategory: reported ? "contains_women" : null,
          reporterNote: reported ? "look" : null, uploaderNote: null, aiLevels: reported ? null : AI,
          claimedBy: STAFF.reviewer, claimedUntil: null, priorDecisions: [], appealsFiledAt: [],
        },
        mode
      );
      expect(Object.fromEntries(Object.keys(view).map((k) => [k, out[k]]))).toEqual(view);
      expect("aiLevels" in out).toBe(mode === "shown");
      expect(JSON.stringify(out)).not.toMatch(new RegExp(`${m.uploaderId}|${other.id}`));
      await db.raw.query(`update moderation.review_queue set status = 'resolved' where id = $1`, [id]);
    });
  }
});
