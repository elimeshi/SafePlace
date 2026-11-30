/**
 * Report routing v2 (Phase 8 plan §3.5, ADR 0022): a report becomes media
 * tasks for reviewers, a conduct case for admins, or both, by category and by
 * whether the target has resolved media. One report is one case — never
 * collapsed — so report volume never becomes a signal (07 §3.1).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost, seedFixtures, USER } from "../seed";

let db: TestDb;
const reporter = USER.maleFiltered;
const author = USER.author;
const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;

const POST_MEDIA = hx("7a01"); // 2 resolved media + 1 pending
const POST_BARE = hx("7a02"); // no media
const COMMENT = hx("7a03"); // 1 resolved media on the comment
const CONV = hx("7a04");
const MSG_MEDIA = hx("7a05"); // 1 resolved media on the message
const MSG_BARE = hx("7a06");
const M_POST_A = hx("7b01");
const M_POST_B = hx("7b02");
const M_POST_PENDING = hx("7b03");
const M_COMMENT = hx("7b04");
const M_MSG = hx("7b05");

async function addMedia(id: string, parentCol: string, parentId: string, cls: "general" | "contains_women" | "pending_review") {
  const lv = cls === "pending_review" ? [null, null, null, null] : [cls === "contains_women" ? 1 : 0, 0, 0, 0];
  await db.raw.query(
    `insert into public.media_items (id, ${parentCol}, uploader_id, storage_path, classification, classified_at,
                                     sex_level, violence_level, religion_level, addictions_level)
     values ($1, $2, $3, $4, $5, now(), $6, $7, $8, $9)`,
    [id, parentId, author.id, `media/${id}`, cls, ...lv]
  );
}

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await insertPublicPost(db.raw, POST_MEDIA, author.id, "with media");
  await insertPublicPost(db.raw, POST_BARE, author.id, "text only");
  await addMedia(M_POST_A, "post_id", POST_MEDIA, "general");
  await addMedia(M_POST_B, "post_id", POST_MEDIA, "contains_women");
  await addMedia(M_POST_PENDING, "post_id", POST_MEDIA, "pending_review");
  await db.raw.query(`insert into public.comments (id, post_id, author_id, text) values ($1, $2, $3, 'c')`, [
    COMMENT,
    POST_BARE,
    author.id,
  ]);
  await addMedia(M_COMMENT, "comment_id", COMMENT, "general");
  await db.raw.query(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3)`, [
    CONV,
    author.id,
    reporter.id,
  ]);
  for (const m of [MSG_MEDIA, MSG_BARE]) {
    await db.raw.query(`insert into public.messages (id, conversation_id, sender_id, text) values ($1, $2, $3, 'm')`, [
      m,
      CONV,
      author.id,
    ]);
  }
  await addMedia(M_MSG, "message_id", MSG_MEDIA, "general");
});
afterAll(async () => {
  await db.close();
});

let noteSeq = 0;
/** Files a report as the reporter; returns its id and the unique note it carried. */
async function report(targetType: string, targetId: string, category: string): Promise<{ id: string; note: string }> {
  noteSeq += 1;
  const note = `note-${noteSeq}`;
  const { rows } = await db.asUser(reporter.id, (q) =>
    q.query<{ id: string }>(
      `insert into public.reports (reporter_id, target_type, target_id, category, free_text_explanation)
       values ($1, $2, $3, $4, $5) returning id`,
      [reporter.id, targetType, targetId, category, note]
    )
  );
  return { id: rows[0]!.id, note };
}

interface Task {
  media_item_id: string;
  post_id: string | null;
  comment_id: string | null;
  message_id: string | null;
  lane: string;
  reason: string;
  report_category: string;
  sla_min: number;
}
const tasksFor = async (note: string) =>
  (
    await db.asService((q) =>
      q.query<Task>(
        `select media_item_id, post_id, comment_id, message_id, lane, reason, report_category,
                round(extract(epoch from sla_due_at - created_at) / 60)::int as sla_min
           from moderation.review_queue where reporter_note = $1 order by media_item_id`,
        [note]
      )
    )
  ).rows;

interface Case {
  kind: string;
  lane: string;
  status: string;
  subject_user_id: string | null;
  post_id: string | null;
  comment_id: string | null;
  message_id: string | null;
  report_category: string;
  reporter_id: string;
  reporter_note: string;
  sla_min: number;
}
const casesFor = async (reportId: string) =>
  (
    await db.asService((q) =>
      q.query<Case>(
        `select kind, lane, status, subject_user_id, post_id, comment_id, message_id,
                report_category, reporter_id, reporter_note,
                round(extract(epoch from sla_due_at - created_at) / 60)::int as sla_min
           from moderation.conduct_cases where report_id = $1`,
        [reportId]
      )
    )
  ).rows;

describe("contains_women", () => {
  it("on a post with media: one images task per resolved media item, no case", async () => {
    const r = await report("post", POST_MEDIA, "contains_women");
    const tasks = await tasksFor(r.note);
    expect(tasks.map((t) => t.media_item_id)).toEqual([M_POST_A, M_POST_B]); // the pending item is skipped
    for (const t of tasks) {
      expect(t).toMatchObject({ lane: "images", reason: "user_report", report_category: "contains_women", post_id: POST_MEDIA, sla_min: 240 });
    }
    expect(await casesFor(r.id)).toHaveLength(0);
  });

  it("on a post without media: a standard case", async () => {
    const r = await report("post", POST_BARE, "contains_women");
    expect(await tasksFor(r.note)).toHaveLength(0);
    expect(await casesFor(r.id)).toEqual([
      expect.objectContaining({ kind: "report", lane: "standard", status: "pending", post_id: POST_BARE, subject_user_id: author.id, sla_min: 1440 }),
    ]);
  });

  it("on a comment with media: a task for the comment's media", async () => {
    const r = await report("comment", COMMENT, "contains_women");
    const tasks = await tasksFor(r.note);
    expect(tasks).toEqual([expect.objectContaining({ media_item_id: M_COMMENT, comment_id: COMMENT, lane: "images" })]);
    expect(await casesFor(r.id)).toHaveLength(0);
  });

  it("on a message without media: a standard case", async () => {
    const r = await report("message", MSG_BARE, "contains_women");
    expect(await tasksFor(r.note)).toHaveLength(0);
    expect(await casesFor(r.id)).toEqual([expect.objectContaining({ lane: "standard", message_id: MSG_BARE, subject_user_id: author.id })]);
  });

  it("on a user (who has an avatar): a standard case, never a media task", async () => {
    const r = await report("user", author.id, "contains_women");
    expect(await tasksFor(r.note)).toHaveLength(0);
    expect(await casesFor(r.id)).toEqual([
      expect.objectContaining({ lane: "standard", subject_user_id: author.id, post_id: null, comment_id: null, message_id: null }),
    ]);
  });
});

describe("dangerous_content", () => {
  it("on a post with media: urgent tasks AND an urgent case", async () => {
    const r = await report("post", POST_MEDIA, "dangerous_content");
    const tasks = await tasksFor(r.note);
    expect(tasks.map((t) => t.media_item_id)).toEqual([M_POST_A, M_POST_B]);
    for (const t of tasks) expect(t).toMatchObject({ lane: "urgent", sla_min: 60 });
    expect(await casesFor(r.id)).toEqual([expect.objectContaining({ lane: "urgent", post_id: POST_MEDIA, sla_min: 60 })]);
  });

  it("on a message with media: urgent task for the message's media and an urgent case", async () => {
    const r = await report("message", MSG_MEDIA, "dangerous_content");
    expect(await tasksFor(r.note)).toEqual([expect.objectContaining({ media_item_id: M_MSG, message_id: MSG_MEDIA, lane: "urgent" })]);
    expect(await casesFor(r.id)).toEqual([expect.objectContaining({ lane: "urgent", message_id: MSG_MEDIA })]);
  });

  it("on a post without media: an urgent case only", async () => {
    const r = await report("post", POST_BARE, "dangerous_content");
    expect(await tasksFor(r.note)).toHaveLength(0);
    expect(await casesFor(r.id)).toEqual([expect.objectContaining({ lane: "urgent" })]);
  });

  it("on a user: an urgent case (§3.6 wins over the §3.5 row)", async () => {
    const r = await report("user", author.id, "dangerous_content");
    expect(await casesFor(r.id)).toEqual([expect.objectContaining({ lane: "urgent" })]);
  });
});

describe("other categories", () => {
  it("harassment on a post with media: a standard case, no media task", async () => {
    const r = await report("post", POST_MEDIA, "harassment");
    expect(await tasksFor(r.note)).toHaveLength(0);
    const cases = await casesFor(r.id);
    expect(cases).toEqual([
      expect.objectContaining({
        kind: "report",
        lane: "standard",
        report_category: "harassment",
        reporter_id: reporter.id,
        reporter_note: r.note,
        subject_user_id: author.id,
      }),
    ]);
  });

  it("harassment on a comment: a standard case on the comment", async () => {
    const r = await report("comment", COMMENT, "harassment");
    expect(await tasksFor(r.note)).toHaveLength(0);
    expect(await casesFor(r.id)).toEqual([expect.objectContaining({ lane: "standard", comment_id: COMMENT })]);
  });
});

describe("one report, one case", () => {
  it("ten reports on one post are ten cases, and nothing is decided", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) ids.push((await report("post", POST_BARE, "spam")).id);
    const { rows } = await db.asService((q) =>
      q.query<{ n: number }>(`select count(*)::int as n from moderation.conduct_cases where report_id = any($1::uuid[])`, [ids])
    );
    expect(rows[0]!.n).toBe(10);
    const { rows: actions } = await db.asService((q) =>
      q.query(`select 1 from public.moderation_actions where target_user_id = $1`, [author.id])
    );
    expect(actions).toHaveLength(0);
  });

  it("ten contains_women reports on one media post are ten tasks per item", async () => {
    const notes: string[] = [];
    for (let i = 0; i < 10; i += 1) notes.push((await report("post", POST_MEDIA, "contains_women")).note);
    const { rows } = await db.asService((q) =>
      q.query<{ n: number }>(`select count(*)::int as n from moderation.review_queue where reporter_note = any($1)`, [notes])
    );
    expect(rows[0]!.n).toBe(20);
  });
});
