/**
 * Console dashboards (migration 20261201100100; Phase 8 plan §2 forks 18/26,
 * §4.2 8b): admin-and-up only, one audit row per call, aggregates over a small
 * seeded set, and nothing in any output that is content, a path or a user's name.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: TestDb;
const raw = <T = J>(sql: string, p: unknown[] = []) => db.raw.query<T>(sql, p).then((r) => r.rows);
const call = <T = J>(staff: string, expr: string, aal: "aal1" | "aal2" = "aal2") =>
  db.asStaff(staff, (q) => q.query<{ r: T }>(`select console.${expr} as r`), { aal }).then((r) => r.rows[0]!.r);
const m = Array.from({ length: 6 }, () => randomUUID());
const ZERO = { sex: 0, violence: 0, religion: 0, addictions: 0 };
let uploader: string;

beforeAll(async () => {
  db = await createTestDb();
  await seedStaff(db.raw);
  uploader = randomUUID();
  await raw(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'u@t.test', '{"gender":"male","display_name":"Uploader Name"}')`,
    [uploader]
  );
  const post = randomUUID();
  await insertPublicPost(db.raw, post, uploader, "secret post text");
  for (const id of m) {
    await raw(`insert into public.media_items (id, post_id, uploader_id, storage_path) values ($1, $2, $3, $4)`, [id, post, uploader, `media/${id}`]);
  }
  // m0 general, m1 a dedupe copy of m0, m2 refused (urgent task), m3 uncertain after escalation (images task);
  // m4, m5 still queued.
  const done = (id: string, cls: string, provider: string, model: string, verdict: string, conf: number, levels: J | null, reason: string | null, ai: J | null) =>
    raw(`select moderation.complete_classification_job($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, null, null, $10)`, [
      id, cls, provider, model, verdict, conf, levels, reason, ai, id === m[3] ? "claude-sonnet-5-5" : null,
    ]);
  await done(m[0]!, "general", "anthropic", "claude-haiku-5-5", "levels", 0.97, ZERO, null, null);
  await done(m[1]!, "general", "dedupe", `copy:${m[0]}`, "duplicate", 1, ZERO, null, null);
  await done(m[2]!, "pending_review", "anthropic", "claude-haiku-5-5", "refused", 0, null, "ai_refusal", null);
  const aiM3 = { ...ZERO, sex: "uncertain" };
  await done(m[3]!, "pending_review", "anthropic", "claude-haiku-5-5", "levels", 0, null, "ai_medium_confidence", aiM3);

  // Queues: the refusal task is late, the uncertain task stuck; an urgent case at risk,
  // a ban appeal, a standard case resolved late, and two images tasks resolved on time.
  await raw(`update moderation.review_queue set created_at = now() - interval '2 hours', sla_due_at = now() - interval '1 hour' where media_item_id = $1`, [m[2]]);
  await raw(`update moderation.review_queue set skip_count = 2 where media_item_id = $1`, [m[3]]);
  const [task3] = await raw<{ id: string }>(`select id from moderation.review_queue where media_item_id = $1`, [m[3]]);
  await raw(
    `insert into moderation.conduct_cases (kind, lane, created_at, sla_due_at, subject_user_id)
     values ('report', 'urgent', now() - interval '50 minutes', now() + interval '10 minutes', $1)`,
    [uploader]
  );
  const [ban] = await raw<{ id: string }>(
    `insert into public.moderation_actions (target_user_id, decided_by_moderator_id, reason, rule_violated, penalty_type)
     values ($1, $2, 'x', 'physical_threat', 'permanent_ban') returning id`,
    [uploader, STAFF.admin]
  );
  await raw(`insert into moderation.conduct_cases (kind, lane, subject_user_id, appeal_action_id) values ('penalty_appeal', 'appeals', $1, $2)`, [uploader, ban!.id]);
  await raw(
    `insert into moderation.conduct_cases (kind, lane, status, created_at, sla_due_at, resolved_at, subject_user_id)
     values ('report', 'standard', 'resolved', now() - interval '3 hours', now() - interval '1 hour', now() - interval '30 minutes', $1)`,
    [uploader]
  );
  await raw(
    `insert into moderation.review_queue (reason, media_item_id, status, created_at, resolved_at)
     values ('user_report', $1, 'resolved', now() - interval '1 hour', now())`,
    [m[0]]
  );
  const [appealTask] = await raw<{ id: string }>(
    `insert into moderation.review_queue (reason, media_item_id, status, resolved_at)
     values ('ai_classification_appeal', $1, 'resolved', now()) returning id`,
    [m[3]]
  );

  // Reviewer work: a blind decision that agrees with the AI on every group it answered,
  // a prohibited verdict made with the AI shown (not compared), a propagated copy (not
  // counted), and reviewer2's appeal decision changing the first one.
  const decide = (who: string, media: string, levels: J | null, group: string | null, ai: J | null, mode: string | null, at: string, task: string | null = null, from: string | null = null) =>
    raw<{ id: string }>(
      `insert into moderation.media_decisions (media_item_id, task_id, reviewer_id, levels, prohibited_group, ai_levels, ai_mode, created_at, propagated_from)
       values ($1, $2, $3, $4, $5, $6, $7, now() - $8::interval, $9) returning id`,
      [media, task, who, levels, group, ai, mode, at, from]
    );
  const [first] = await decide(STAFF.reviewer, m[3]!, { ...ZERO, sex: 1 }, null, aiM3, "blind", "2 hours", task3!.id);
  await decide(STAFF.reviewer, m[0]!, null, "violence", { ...ZERO, violence: 2 }, "shown", "1 hour");
  await decide(STAFF.reviewer, m[1]!, { ...ZERO, sex: 1 }, null, null, null, "2 hours", null, first!.id);
  await decide(STAFF.reviewer2, m[3]!, ZERO, null, null, "blind", "10 minutes", appealTask!.id);
  await raw(`insert into moderation.review_skips (task_id, reviewer_id, reason) values ($1, $2, 'cannot_view')`, [task3!.id, STAFF.reviewer]);
  for (const action of ["review.claim", "review.decide", "review.enter"]) {
    await raw(`select moderation.audit($1, 'reviewer', $2, null, null, null, null)`, [STAFF.reviewer, action]);
  }
});
afterAll(async () => {
  await db.close();
});

const sum = (days: J[], f: (d: J) => number) => days.reduce((a, d) => a + f(d), 0);

describe("role gates", () => {
  const exprs = ["dash_ops()", "dash_reviewers(7)", "dash_classifier(7)", "classification_log()"];
  it.each(exprs)("%s: a reviewer and an admin at aal1 are refused", async (expr) => {
    await expect(call(STAFF.reviewer, expr)).rejects.toMatchObject({ code: "42501" });
    await expect(call(STAFF.admin, expr, "aal1")).rejects.toMatchObject({ code: "42501" });
    await expect(call(STAFF.senior, expr)).resolves.toBeDefined();
  });
  it("a range other than 1, 7 or 30 days is invalid", async () => {
    await expect(call(STAFF.admin, "dash_reviewers(14)")).rejects.toMatchObject({ code: "22023" });
    await expect(call(STAFF.admin, "dash_classifier(0)")).rejects.toMatchObject({ code: "22023" });
  });
});

describe("aggregates", () => {
  it("dash_ops: lanes with late / at-risk, stuck, intake, SLA, platform counts, cost", async () => {
    const o = await call(STAFF.admin, "dash_ops()");
    expect(o.lanes.urgent).toMatchObject({ open: 2, late: 1, risk: 1 });
    expect(o.lanes.images).toMatchObject({ open: 1, late: 0 });
    expect(o.lanes.standard.open).toBe(0);
    expect(o.lanes.appeals).toMatchObject({ open: 1, needs_senior: 1 });
    expect(o.stuck).toBe(1);
    expect(o.days).toHaveLength(30);
    const intake = (l: string) => sum(o.days, (d) => d.intake[l] ?? 0);
    expect([intake("urgent"), intake("images"), intake("standard"), intake("appeals")]).toEqual([2, 3, 1, 1]);
    const sla = (l: string) => [sum(o.days, (d) => d.sla[l]?.[0] ?? 0), sum(o.days, (d) => d.sla[l]?.[1] ?? 0)];
    expect([sla("urgent"), sla("images"), sla("standard"), sla("appeals")]).toEqual([[0, 1], [2, 2], [0, 1], [0, 0]]);
    expect([o.users, sum(o.days, (d) => d.signups), sum(o.days, (d) => d.posts), sum(o.days, (d) => d.reports)]).toEqual([1, 1, 1, 0]);
    expect(o.worker_lag_s).toBeGreaterThanOrEqual(0);
  });

  it("cost: primary calls at the seeded eval price, escalation calls counted unpriced", async () => {
    const [k] = await raw(`select price_per_1k from moderation.moderation_config`);
    expect(k!.price_per_1k).toEqual({ "claude-haiku-5-5": 0.164 });
    await raw(`update moderation.moderation_config set price_per_1k = '{"claude-haiku-5-5": 1000}'`);
    // Dedupe makes no model call; the escalation model (sonnet) has no price.
    expect((await call(STAFF.admin, "dash_ops()")).cost).toEqual({ calls: 3, escalations: 1, usd: 3, unpriced: 1 });
  });

  it("dash_reviewers: passive numbers per reviewer, copies excluded, agreement only when blind", async () => {
    const r = await call(STAFF.admin, "dash_reviewers(7)");
    expect(r.ai_mode).toBe("blind_then_feedback");
    const by = Object.fromEntries(r.rows.map((x: J) => [x.name, x]));
    expect(Object.keys(by).sort()).toEqual(["reviewer", "reviewer2"]);
    expect(by.reviewer).toMatchObject({ decisions: 2, prohibited: 1, agree: 1, agree_of: 1, skips: 1, changed_on_appeal: 1, active_hours: 1 });
    expect(by.reviewer2).toMatchObject({ decisions: 1, agree_of: 0, changed_on_appeal: 0, skips: 0 });
  });

  it("dash_classifier: dedupe over every row; model rates and group levels over model-answered rows", async () => {
    const c = await call(STAFF.admin, "dash_classifier(1)");
    expect(c).toMatchObject({ total: 4, dedupe: 1, model: 3, human: 2, refused: 1, escalated: 1 });
    expect(c.groups.sex).toEqual({ n: 2, l0: 1, l12: 0, uncertain: 1, l3: 0 }); // the dedupe copy is not counted
    expect(c.groups.violence).toMatchObject({ n: 2, l0: 2 });
    expect(c.median_latency_s).toBeGreaterThanOrEqual(0);
  });

  it("classification_log: newest first, metadata only, a dedupe row names its source", async () => {
    const rows = await db.asStaff(STAFF.admin, (q) => q.query<J>(`select * from console.classification_log(null, 10)`)).then((r) => r.rows);
    expect(rows).toHaveLength(4);
    expect(Object.keys(rows[0]!).sort()).toEqual([
      "at", "confidence", "copy_of", "escalated_model_id", "id", "latency_ms", "levels", "media_item_id", "model_id", "outcome", "provider", "verdict",
    ]);
    const dup = rows.find((x) => x.provider === "dedupe")!;
    expect([dup.copy_of, dup.model_id, dup.media_item_id]).toEqual([m[0], null, m[1]]);
    expect(rows.find((x) => x.media_item_id === m[0])!.confidence).toBe(0.97);
    const esc = rows.find((x) => x.media_item_id === m[3])!;
    expect([esc.model_id, esc.escalated_model_id]).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
  });
});

// Review regressions (8b independent review).
describe("review fixes", () => {
  it("posts per day count published posts only", async () => {
    const posts = async () => sum((await call(STAFF.admin, "dash_ops()")).days, (d) => d.posts);
    const before = await posts();
    await raw(`insert into public.posts (id, author_id, text, status) values ($1, $2, 'draft', 'draft')`, [randomUUID(), uploader]);
    expect(await posts()).toBe(before);
  });

  it("a prohibited verdict where the AI was uncertain in that group is not compared", async () => {
    const [r] = await raw(`select moderation.agrees_with_ai(null, 'sex', '{"sex":"uncertain","violence":0}'::jsonb) as a`);
    expect(r!.a).toBeNull();
  });

  it("an admin's review-area work is not listed among reviewers", async () => {
    await raw(`insert into moderation.media_decisions (media_item_id, reviewer_id, levels) values ($1, $2, '{"sex":0}')`, [m[0], STAFF.senior]);
    const r = await call(STAFF.admin, "dash_reviewers(1)");
    expect(r.rows.map((x: J) => x.name).sort()).toEqual(["reviewer", "reviewer2"]);
  });

  it("the log pages over rows with the same timestamp, and a 25-day backlog fits its latency", async () => {
    await raw(`update moderation.classification_jobs set created_at = now() - interval '25 days' where media_item_id = $1`, [m[4]]);
    await raw(`select moderation.complete_classification_job($1, 'general', 'anthropic', 'claude-haiku-5-5', 'levels', 0.9, 0, $2)`, [m[4], ZERO]);
    await raw(`select moderation.complete_classification_job($1, 'general', 'anthropic', 'claude-haiku-5-5', 'levels', 0.9, 0, $2)`, [m[5], ZERO]);
    await raw(`update moderation.classification_scores set created_at = date_trunc('second', now()) + interval '1 day' where media_item_id = any($1)`, [[m[4], m[5]]]);
    const page = (before: J | null) =>
      db.asStaff(STAFF.admin, (q) => q.query<J>(`select * from console.classification_log($1, 1, $2)`, [before?.at ?? null, before?.id ?? null])).then((r) => r.rows[0]!);
    const first = await page(null);
    const second = await page(first);
    expect([first.media_item_id, second.media_item_id].sort()).toEqual([m[4], m[5]].sort());
    expect(Number([first, second].find((x) => x.media_item_id === m[4])!.latency_ms)).toBeGreaterThan(2 ** 31);
  });
});

it("no content, path or user name in any output; every call is audited", async () => {
  const before = (await raw<{ n: number }>(`select count(*)::int n from moderation.audit_log where actor_id = $1 and action like 'dash.%'`, [STAFF.senior]))[0]!.n;
  const outputs = await Promise.all(
    ["dash_ops()", "dash_reviewers(30)", "dash_classifier(30)"].map((e) => call(STAFF.senior, e))
  );
  outputs.push(await db.asStaff(STAFF.senior, (q) => q.query(`select * from console.classification_log()`)).then((r) => r.rows));
  const text = JSON.stringify(outputs);
  for (const leak of ["media/", "secret post text", "Uploader Name", uploader]) expect(text).not.toContain(leak);
  const audit = await raw(`select action, detail from moderation.audit_log where actor_id = $1 and action like 'dash.%' order by id`, [STAFF.senior]);
  expect(audit.slice(before).map((a) => a.action)).toEqual(["dash.ops", "dash.reviewers", "dash.classifier", "dash.classification_log"]);
  expect(audit[before + 1]!.detail).toEqual({ days: 30 });
});
