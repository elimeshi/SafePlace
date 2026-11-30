/**
 * Contract tests (Phase 8a Task 10): the staff console's typed wrappers
 * (apps/moderation-console/src/api) run against the real console.* SQL in
 * PGlite through the supabase-js-shaped adapter, as seeded staff with a staff
 * JWT. They prove the RPC names, argument names, result shapes and error codes
 * the screens rely on match the migrations.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@safeplace/api-client";
import { supabaseSessionApi, type ConsoleMe } from "@safeplace/moderation-console/src/api/session";
import {
  ReviewError,
  supabaseReviewApi,
  type DecideResult,
  type HistoryRow,
  type QueueRow,
  type ReviewApi,
  type ReviewErrorCode,
  type ReviewTask,
} from "@safeplace/moderation-console/src/api/review";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost, seedFixtures, USER } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";
import { pgliteClient } from "../supabase-adapter";

let db: TestDb;
const GONE = "00000000-0000-0000-0000-0000000005bf";
const MISSING = "00000000-0000-0000-0000-0000000005be";
const MEDIA_BASE = "https://media.test";
const AI = { sex: 1, violence: 0, religion: 0, addictions: 0 };
const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  await db.raw.query(`insert into auth.users (id, email, raw_app_meta_data) values ($1, 'gone@staff.test', '{"staff":true}')`, [GONE]);
  await db.raw.query(`insert into staff.members (user_id, display_name, role, active) values ($1, 'gone', 'reviewer', false)`, [GONE]);
  reviewer = review(STAFF.reviewer);
  reviewer2 = review(STAFF.reviewer2);
});
afterAll(async () => {
  await db.close();
});

type StaffOpts = { aal?: "aal1" | "aal2"; sessionId?: string };
const client = (who: string, opts: StaffOpts = {}) => pgliteClient(db, who, opts);
// supabaseSessionApi reads auth.mfa when built; me() never touches auth, so an empty stub suffices.
const session = (who: string, opts?: StaffOpts) =>
  supabaseSessionApi(Object.assign(client(who, opts), { auth: { mfa: {} } }) as SupabaseClient);
const review = (who: string, opts?: StaffOpts) => supabaseReviewApi(client(who, opts), MEDIA_BASE);
let reviewer: ReviewApi;
let reviewer2: ReviewApi;

let seq = 0;
/** A pending_review image on a fresh public post with an open AI task (as console-review.test). */
async function newTask() {
  seq += 1;
  const n = String(seq).padStart(2, "0");
  const [post, media] = [hx(`8e${n}`), hx(`8f${n}`)];
  await insertPublicPost(db.raw, post, USER.author.id, `text ${n}`);
  await db.raw.query(
    `insert into public.media_items (id, post_id, uploader_id, storage_path, content_type, classification)
     values ($1, $2, $3, $4, 'image/jpeg', 'pending_review')`,
    [media, post, USER.author.id, `media/${media}`]
  );
  const { rows } = await db.raw.query<{ id: string }>(
    `insert into moderation.review_queue (reason, media_item_id, post_id, subject_user_id, ai_levels)
     values ('ai_medium_confidence', $1, $2, $3, $4) returning id`,
    [media, post, USER.author.id, JSON.stringify(AI)]
  );
  return { task: rows[0]!.id, media, text: `text ${n}`, path: `media/${media}` };
}

// The compiler forces each list to name every field of the wrapper's type, so
// a renamed or dropped SQL column fails here rather than on a screen.
const keys = <T>(o: Record<keyof T, true>) => Object.keys(o).sort();
const QUEUE_KEYS = keys<QueueRow>({
  id: true, lane: true, reason: true, created_at: true, sla_due_at: true, context_kind: true, media_count: true,
  media_open: true, report_category: true, is_appeal: true, stuck: true, skip_count: true, claimed: true,
  claimed_by_me: true, claimed_until: true, sla_state: true,
});
const TASK_KEYS = keys<ReviewTask>({
  id: true, reason: true, contextKind: true, text: true, groupName: true, commentOn: true, uploaderLabel: true, reporterLabel: true,
  reportCategory: true, reporterNote: true, uploaderNote: true, aiLevels: true, lane: true, slaDueAt: true,
  claimedUntil: true, isAppeal: true, stuck: true, media: true, siblings: true,
});
const DECIDE_KEYS = keys<DecideResult>({ decision_id: true, copies: true, ai_levels: true });
const HISTORY_KEYS = keys<HistoryRow>({
  at: true, kind: true, task_id: true, reason: true, context_kind: true, levels: true, prohibited_group: true,
  skip_reason: true, copies: true, appeal_state: true,
});

describe("session: me()", () => {
  it.each<[string, () => ReturnType<typeof session>, ConsoleMe]>([
    ["a reviewer at aal2", () => session(STAFF.reviewer),
      { role: "reviewer", active: true, aal: "aal2", review_entered: false, display_name: "reviewer" }],
    ["a reviewer at aal1", () => session(STAFF.reviewer, { aal: "aal1" }),
      { role: "reviewer", active: true, aal: "aal1", review_entered: false, display_name: "reviewer" }],
    ["an admin who has not entered", () => session(STAFF.admin, { sessionId: "fresh" }),
      { role: "admin", active: true, aal: "aal2", review_entered: false, display_name: "admin" }],
    ["a deactivated member", () => session(GONE),
      { role: "reviewer", active: false, aal: "aal2", review_entered: false, display_name: "gone" }],
  ])("%s", async (_, api, expected) => {
    expect(await api().me()).toEqual(expected);
  });

  it("review enter() flips review_entered for that session only", async () => {
    await review(STAFF.admin, { sessionId: "entered" }).enter();
    expect((await session(STAFF.admin, { sessionId: "entered" }).me()).review_entered).toBe(true);
    expect((await session(STAFF.admin, { sessionId: "other" }).me()).review_entered).toBe(false);
  });
});

describe("review flow through the wrapper", () => {
  it("list -> claim -> get -> mediaUrl -> logReveal -> decide -> history", async () => {
    const t = await newTask();

    const row = (await reviewer.list(null)).find((r) => r.id === t.task);
    expect(Object.keys(row!).sort()).toEqual(QUEUE_KEYS);
    expect(row).toMatchObject({ lane: "images", context_kind: "public", media_count: 1, claimed: false, claimed_until: null, sla_state: "ok" });
    expect(Date.parse(row!.sla_due_at)).toBeGreaterThan(Date.now());

    const until = await reviewer.claim(t.task);
    expect(Date.parse(until)).toBeGreaterThan(Date.now());

    const task = await reviewer.get(t.task);
    // aiLevels is present only in ai_answer_mode `shown`; the default is blind_then_feedback.
    expect(Object.keys(task).sort()).toEqual(TASK_KEYS.filter((k) => k !== "aiLevels"));
    expect(task).toMatchObject({
      id: t.task, reason: "ai_medium_confidence", contextKind: "public", text: t.text, uploaderLabel: "A",
      reporterLabel: null, lane: "images", isAppeal: false, stuck: false,
      media: [{ id: t.media, contentType: "image/jpeg" }],
      siblings: [{ taskId: t.task, mediaId: t.media, position: 1, state: "mine" }],
    });
    expect(Date.parse(task.claimedUntil!)).toBe(Date.parse(until));

    const url = await reviewer.mediaUrl(t.task, t.media);
    expect(url).toMatch(/^https:\/\/media\.test\/review\/media\?ticket=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(url).not.toContain(t.path);

    await reviewer.logReveal(t.task, t.media, "reveal");
    await reviewer.logReveal(t.task, t.media, "colour");

    const levels = { sex: 1, violence: 0, religion: 2, addictions: 0 } as const;
    const result = await reviewer.decide(t.task, { levels });
    expect(Object.keys(result).sort()).toEqual(DECIDE_KEYS);
    expect(result).toMatchObject({ copies: 0, ai_levels: AI });
    const { rows } = await db.raw.query(`select classification, sex_level, religion_level from public.media_items where id = $1`, [t.media]);
    expect(rows[0]).toEqual({ classification: "contains_women", sex_level: 1, religion_level: 2 });

    const [last] = await reviewer.history(1);
    expect(Object.keys(last!).sort()).toEqual(HISTORY_KEYS);
    expect(last).toMatchObject({ kind: "decision", task_id: t.task, levels, context_kind: "public", copies: 0 });
  });

  it("two skips mark the task stuck; stuck rows can be left out of the list", async () => {
    const t = await newTask();
    await reviewer.claim(t.task);
    expect(await reviewer.skip(t.task, "cannot_view")).toBe(false);
    await reviewer2.claim(t.task);
    expect(await reviewer2.skip(t.task, "need_other_opinion")).toBe(true);

    const admin = review(STAFF.admin, { sessionId: "entered" });
    expect((await admin.list(null)).find((r) => r.id === t.task)).toMatchObject({ stuck: true, skip_count: 2 });
    expect((await admin.list(null, false)).map((r) => r.id)).not.toContain(t.task);
    expect((await reviewer2.history(1))[0]).toMatchObject({ kind: "skip", task_id: t.task, skip_reason: "need_other_opinion" });
  });
});

describe("review error mapping (real SQL errors -> ReviewErrorCode)", () => {
  const held = { task: "", media: "" };
  const done = { task: "" };
  const lapsed = { task: "" };
  beforeAll(async () => {
    Object.assign(held, await newTask());
    await reviewer.claim(held.task);
    done.task = (await newTask()).task;
    await reviewer.claim(done.task);
    await reviewer.decide(done.task, { prohibited: "violence" });
    lapsed.task = (await newTask()).task;
    await reviewer.claim(lapsed.task);
    await db.raw.query(`update moderation.review_queue set claimed_until = now() - interval '1 second' where id = $1`, [lapsed.task]);
  });

  const offline: ReviewApi = supabaseReviewApi(
    { schema: () => ({ rpc: () => Promise.reject(new TypeError("fetch failed")) }) } as unknown as SupabaseClient,
    MEDIA_BASE
  );

  it.each<[string, () => Promise<unknown>, ReviewErrorCode]>([
    ["claiming a task someone else holds", () => reviewer2.claim(held.task), "claimed_by_other"],
    ["opening a task without a claim", () => reviewer2.get(held.task), "not_claimed"],
    ["releasing someone else's claim", () => reviewer2.release(held.task), "not_claimed"],
    // The SQL says "no active claim" for a lapsed claim too, so `claim_expired` is never produced.
    ["opening a task whose claim lapsed", () => reviewer.get(lapsed.task), "not_claimed"],
    ["claiming a resolved task", () => reviewer2.claim(done.task), "resolved"],
    ["claiming a task that does not exist", () => reviewer.claim(MISSING), "not_found"],
    ["an admin listing without enter()", () => review(STAFF.admin, { sessionId: "not-entered" }).list(null), "forbidden"],
    ["a reviewer at aal1", () => review(STAFF.reviewer, { aal: "aal1" }).list(null), "forbidden"],
    ["a deactivated reviewer", () => review(GONE).list(null), "forbidden"],
    ["a media ticket for media outside the claim", () => reviewer.mediaUrl(held.task, MISSING), "forbidden"],
    ["a transport failure", () => offline.list(null), "network"],
  ])("%s -> %s", async (_, call, code) => {
    const error: unknown = await call().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ReviewError);
    expect((error as ReviewError).code).toBe(code);
  });
});
