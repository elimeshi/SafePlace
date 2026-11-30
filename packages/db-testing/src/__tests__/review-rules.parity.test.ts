/**
 * Review console rules parity (visibility audit, 2026-11-28): the console RPCs
 * agree with canDecideReviewTask (review_claim + review_decide) and with
 * canSignReviewMedia (review_media_ticket + the proxy's redeem).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canDecideReviewTask, canSignReviewMedia, type ReviewReason, type ReviewTaskRecord, type StaffActor, type StaffRole } from "@safeplace/visibility-policy";
import { createTestDb, type Querier, type TestDb } from "../harness";
import { insertPublicPost, seedFixtures, USER } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

let db: TestDb;
const author = USER.author.id;
const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;
const LV = { sex: 0, violence: 0, religion: 0, addictions: 0 };
const LEVELS = JSON.stringify({ levels: LV });
const ROLE: Record<string, StaffRole> = { [STAFF.reviewer]: "reviewer", [STAFF.reviewer2]: "reviewer", [STAFF.admin]: "admin" };

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  await db.asStaff(STAFF.admin, (q) => q.query(`select console.review_enter()`)); // session s1
});
afterAll(async () => {
  await db.close();
});

let seq = 0;
async function newTask(reason: ReviewReason): Promise<{ task: string; media: string }> {
  seq += 1;
  const n = String(seq).padStart(2, "0");
  const [post, media] = [hx(`9e${n}`), hx(`9f${n}`)];
  await insertPublicPost(db.raw, post, author, "p");
  await db.raw.query(
    `insert into public.media_items (id, post_id, uploader_id, storage_path, classification) values ($1, $2, $3, $4, 'pending_review')`,
    [media, post, author, `media/${media}`]
  );
  const { rows } = await db.raw.query<{ id: string }>(
    `insert into moderation.review_queue (reason, media_item_id, post_id, subject_user_id) values ($1, $2, $3, $4) returning id`,
    [reason, media, post, author]
  );
  return { task: rows[0]!.id, media };
}

const actorOf = (userId: string, aal: "aal1" | "aal2", sessionId = "s1"): StaffActor => ({
  userId,
  role: ROLE[userId]!,
  active: true,
  aal,
  reviewEntryAcknowledged: ROLE[userId] !== "admin" || sessionId === "s1",
});

/** The task as the rules see it, read from the database. */
async function recordOf(task: string, media: string, reason: ReviewReason): Promise<ReviewTaskRecord> {
  const q = (await db.raw.query<{ claimed_by: string | null; claimed_until: Date | null }>(
    `select claimed_by, claimed_until from moderation.review_queue where id = $1`,
    [task]
  )).rows[0]!;
  const decisions = await db.raw.query<{ reviewer_id: string; created_at: Date }>(
    `select reviewer_id, created_at from moderation.media_decisions where media_item_id = $1`,
    [media]
  );
  const appeals = await db.raw.query<{ created_at: Date }>(`select created_at from moderation.classification_appeals where media_item_id = $1`, [media]);
  return {
    id: task, reason, contextKind: "public", text: null, groupName: null, commentOn: null, uploaderId: author, reporterId: null,
    reportCategory: null, reporterNote: null, uploaderNote: null, aiLevels: null,
    claimedBy: q.claimed_by, claimedUntil: q.claimed_until,
    priorDecisions: decisions.rows.map((d) => ({ reviewerId: d.reviewer_id, at: new Date(d.created_at) })),
    appealsFiledAt: appeals.rows.map((a) => new Date(a.created_at)),
  };
}

describe("review_claim + review_decide agree with canDecideReviewTask", () => {
  // [label, reason, who, aal, earlier decision by reviewer (minutes ago), appeal filed (minutes ago)]
  const cases: [string, ReviewReason, string, "aal1" | "aal2", number | null, number | null][] = [
    ["fresh AI task", "ai_medium_confidence", STAFF.reviewer, "aal2", null, null],
    ["own earlier decision, fresh report task (no appeal)", "user_report", STAFF.reviewer, "aal2", 60, null],
    ["own earlier decision, appeal task", "ai_classification_appeal", STAFF.reviewer, "aal2", 60, null],
    ["own earlier decision, appeal filed after it", "user_report", STAFF.reviewer, "aal2", 60, 30],
    ["own earlier decision, appeal filed before it", "user_report", STAFF.reviewer, "aal2", 60, 90],
    ["another reviewer's earlier decision, appeal task", "ai_classification_appeal", STAFF.reviewer2, "aal2", 60, null],
    ["aal1", "ai_medium_confidence", STAFF.reviewer, "aal1", null, null],
  ];
  for (const [label, reason, who, aal, decidedAgo, appealedAgo] of cases) {
    it(label, async () => {
      const { task, media } = await newTask(reason);
      if (decidedAgo !== null) {
        await db.raw.query(
          `insert into moderation.media_decisions (media_item_id, reviewer_id, levels, created_at) values ($1, $2, $3, now() - make_interval(mins => $4))`,
          [media, STAFF.reviewer, JSON.stringify(LV), decidedAgo]
        );
      }
      if (appealedAgo !== null) {
        await db.raw.query(
          `insert into moderation.classification_appeals (media_item_id, appellant_id, created_at) values ($1, $2, now() - make_interval(mins => $3))`,
          [media, author, appealedAgo]
        );
      }
      // The rule is asked as of before the attempt (its own decision would bar it after), with the claim held,
      // so only two pairs of eyes and the gates decide.
      const rec = { ...(await recordOf(task, media, reason)), claimedBy: who, claimedUntil: new Date(Date.now() + 600_000) };
      let decided = true;
      try {
        await db.asStaff(who, (q: Querier) => q.query(`select console.review_claim($1)`, [task]), { aal });
        await db.asStaff(who, (q: Querier) => q.query(`select console.review_decide($1, $2)`, [task, LEVELS]), { aal });
      } catch (e) {
        if (!/two pairs of eyes|staff access denied/.test((e as Error).message)) throw e;
        decided = false;
      }
      expect(decided).toBe(canDecideReviewTask(actorOf(who, aal), rec, new Date()));
    });
  }
});

describe("review_media_ticket + redeem agree with canSignReviewMedia", () => {
  const ticket = (who: string, task: string, media: string, aal: "aal1" | "aal2" = "aal2", sessionId = "s1") =>
    db
      .asStaff(who, (q: Querier) => q.query<{ k: string }>(`select console.review_media_ticket($1, $2) as k`, [task, media]), { aal, sessionId })
      .then((r) => r.rows[0]!.k)
      .catch((e: Error) => {
        if (!/media not in your claim|no active claim|staff access denied|review area not entered/.test(e.message)) throw e;
        return null;
      });
  const redeem = (k: string) =>
    db.asService((q) => q.query(`select * from moderation.redeem_review_media_ticket($1)`, [k])).then((r) => r.rows.length > 0);

  // [label, claimer, caller, aal, session, expire the claim after the first ticket]
  const cases: [string, string, string, "aal1" | "aal2", string, boolean][] = [
    ["the claim holder", STAFF.reviewer, STAFF.reviewer, "aal2", "s1", false],
    ["another reviewer", STAFF.reviewer, STAFF.reviewer2, "aal2", "s1", false],
    ["an admin who entered the review area this session", STAFF.admin, STAFF.admin, "aal2", "s1", false],
    ["the same admin in a session without the entry", STAFF.admin, STAFF.admin, "aal2", "s2", false],
    ["the holder at aal1", STAFF.reviewer, STAFF.reviewer, "aal1", "s1", false],
    ["the holder after the claim expired", STAFF.reviewer, STAFF.reviewer, "aal2", "s1", true],
  ];
  for (const [label, claimer, caller, aal, session, expire] of cases) {
    it(label, async () => {
      const { task, media } = await newTask("ai_medium_confidence");
      await db.asStaff(claimer, (q: Querier) => q.query(`select console.review_claim($1)`, [task]));
      const earlier = expire ? await ticket(claimer, task, media) : null;
      if (expire) await db.raw.query(`update moderation.review_queue set claimed_until = now() - interval '1 second' where id = $1`, [task]);
      const k = await ticket(caller, task, media, aal, session);
      const want = canSignReviewMedia(actorOf(caller, aal, session), await recordOf(task, media, "ai_medium_confidence"), new Date());
      expect(k !== null, "ticket").toBe(want);
      if (k) expect(await redeem(k), "redeem").toBe(want);
      if (earlier) expect(await redeem(earlier), "an earlier ticket after the claim lapsed").toBe(want);
    });
  }
});
