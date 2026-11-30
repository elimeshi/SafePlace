/**
 * Abuse signals and pattern cases (migration 20261201100000; plan fork 21):
 * the nightly job only flags a user to admins, never acts on them. The SQL
 * threshold rule mirrors abuseSignalsCross.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abuseSignalsCross, adminCaseView, type CaseRecord } from "@safeplace/visibility-policy";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: TestDb;
const raw = <T = J>(sql: string, p: unknown[] = []) => db.raw.query<T>(sql, p).then((r) => r.rows);
const call = (expr: string, p: unknown[] = []) =>
  db.asStaff(STAFF.admin, (q) => q.query<{ r: J }>(`select console.${expr} as r`, p)).then((r) => r.rows[0]!.r);
const run = async () => (await db.asService((q) => q.query<{ n: number }>(`select moderation.run_abuse_signals() as n`))).rows[0]!.n;
const patterns = (u: string) => raw(`select * from moderation.conduct_cases where kind = 'abuse_pattern' and subject_user_id = $1`, [u]);

async function user(): Promise<string> {
  const id = randomUUID();
  await raw(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{"gender":"male","display_name":"u"}')`, [id, `${id}@t.test`]);
  return id;
}
/** `n` reports by `reporter` on fresh posts of `target`, each case resolved as `resolution` (null: left open). */
async function file(reporter: string, target: string, n: number, resolution: string | null): Promise<void> {
  for (let i = 0; i < n; i++) {
    const p = randomUUID();
    await insertPublicPost(db.raw, p, target, "text");
    const [r] = await raw<{ id: string }>(
      `insert into public.reports (reporter_id, target_type, target_id, category) values ($1, 'post', $2, 'spam') returning id`,
      [reporter, p]
    );
    if (resolution)
      await raw(`update moderation.conduct_cases set status = 'resolved', resolved_at = now(), resolution = $2 where report_id = $1`, [r!.id, resolution]);
  }
}
/** A reporter with 10 dismissed reports: crosses the default thresholds (10, 0.80). */
async function crossing(): Promise<{ u: string; target: string }> {
  const [u, target] = [await user(), await user()];
  await file(u, target, 10, "dismissed");
  return { u, target };
}

beforeAll(async () => {
  db = await createTestDb();
  await seedStaff(db.raw);
});
afterAll(async () => {
  await db.close();
});

describe("moderation.abuse_signals_cross mirrors abuseSignalsCross", () => {
  it.each([
    [23, 23, 0.91, 0, null, true],
    [10, 5, 0.8, 0, null, true],
    [9, 9, 1, 0, null, false],
    [10, 1, 1, 0, null, false], // 1 dismissed, 9 pending
    [49, 49, 39 / 49, 0, null, false], // 0.7959…: compared unrounded
    [30, 30, 0.79, 0, null, false],
    [30, 0, null, 0, null, false],
    [0, 0, null, 999, null, false],
    [0, 0, null, 50, 50, true],
  ])("filed %i, decided %i, ratio %s, requests %i (min %s)", async (filed, decided, ratio, requests, reqMin, expected) => {
    const t = { reportsFiledMin: 10, decidedMin: 5, dismissedRatioMin: 0.8, messageRequestsMin: reqMin };
    const [r] = await raw<{ x: boolean }>(`select moderation.abuse_signals_cross($1, $2) as x`, [
      { reports_filed: filed, reports_dismissed: decided, reports_upheld: 0, dismissed_ratio: ratio, message_requests_sent: requests },
      { reports_filed_min: 10, decided_min: 5, dismissed_ratio_min: 0.8, message_requests_min: reqMin },
    ]);
    expect(r!.x).toBe(abuseSignalsCross({ reportsFiled: filed, reportsDecided: decided, dismissedRatio: ratio, messageRequestsSent: requests }, t));
    expect(r!.x).toBe(expected);
  });
});

describe("run_abuse_signals", () => {
  it.each([
    ["8 of 10 dismissed", 8, 2, 0, 1],
    ["9 filed, all dismissed", 9, 0, 0, 0],
    ["7 of 10 decided dismissed, 2 pending", 7, 3, 2, 0],
    ["nothing decided", 0, 0, 12, 0],
    ["10 filed, 1 dismissed, 9 pending", 1, 0, 9, 0],
    ["39 of 49 dismissed (79.6%, not 80%)", 39, 10, 0, 0],
  ])("%s", async (_n, dismissed, upheld, pending, cases) => {
    const [u, target] = [await user(), await user()];
    await file(u, target, dismissed, "dismissed");
    await file(u, target, upheld, "penalized");
    await file(u, target, pending, null);
    await run();
    expect(await patterns(u)).toHaveLength(cases);
  });

  it("opens one case with the numbers, changes nothing on anyone, and never duplicates", async () => {
    const { u, target } = await crossing();
    const snapshot = () =>
      Promise.all([
        raw(`select * from public.profiles where id in ($1, $2) order by id`, [u, target]),
        raw(`select count(*)::int n from public.moderation_actions`),
        raw(`select id, status from public.reports where reporter_id = $1 order by id`, [u]),
        raw(`select id, removed_at from public.posts where author_id = $1 order by id`, [target]),
        raw(`select id, status, resolution from moderation.conduct_cases where kind <> 'abuse_pattern' order by id`),
      ]);
    const before = await snapshot();
    await run();
    await run();
    expect(await snapshot()).toEqual(before);
    const [c, ...more] = await patterns(u);
    expect(more).toEqual([]);
    expect(c).toMatchObject({
      lane: "standard",
      status: "pending",
      pattern: {
        reports_filed: 10, reports_dismissed: 10, reports_upheld: 0, dismissed_ratio: 1, users_reported: 1,
        top_user_reports: 10, message_requests_sent: 0, window_days: 30,
        thresholds: { reports_filed_min: 10, decided_min: 5, dismissed_ratio_min: 0.8, message_requests_min: null },
      },
    });
    expect(await raw(`select signals from moderation.abuse_signals where user_id = $1`, [u])).toHaveLength(1);
  });

  it("a decided pattern is not re-flagged on its reports; reports filed while it was open still count", async () => {
    const { u, target } = await crossing();
    await run();
    const [c] = await patterns(u);
    await call("case_take($1)", [c!.id]);
    await call("case_decide($1, $2)", [c!.id, { type: "dismiss" }]);
    await run();
    expect(await patterns(u)).toHaveLength(1);
    await file(u, target, 10, "dismissed"); // after the first case opened
    await run();
    const all = await patterns(u);
    expect(all.map((x) => [x.status, x.pattern.reports_filed])).toEqual(expect.arrayContaining([["resolved", 10], ["pending", 10]]));
  });

  it("a client cannot date or settle its own report", async () => {
    const [u, p] = [await user(), randomUUID()];
    await insertPublicPost(db.raw, p, await user(), "text");
    const [r] = (
      await db.asUser(u, (q) =>
        q.query<J>(
          `insert into public.reports (reporter_id, target_type, target_id, category, created_at, status)
           values ($1, 'post', $2, 'spam', '2020-01-01', 'resolved') returning created_at, status`,
          [u, p]
        )
      )
    ).rows;
    expect(r!.status).toBe("pending_review");
    expect(Date.now() - r!.created_at.getTime()).toBeLessThan(60_000);
  });
});

describe("deciding a pattern case", () => {
  const opened = async () => {
    const { u } = await crossing();
    await run();
    const [c] = await patterns(u);
    await call("case_take($1)", [c!.id]);
    return { u, id: c!.id as string };
  };

  it("false_report opens a false_reporting case against the subject; no action", async () => {
    const { u, id } = await opened();
    const out = await call("case_decide($1, $2)", [id, { type: "false_report" }]);
    expect(out).toMatchObject({ resolution: "false_report", action_id: null });
    expect(await raw(`select kind, subject_user_id, report_category, pattern from moderation.conduct_cases where id = $1`, [out.new_case_id])).toEqual([
      { kind: "report", subject_user_id: u, report_category: "false_reporting", pattern: { abuse_pattern_case: id } },
    ]);
  });

  it("a ladder warning records a false_reporting strike", async () => {
    const { u, id } = await opened();
    await call("case_decide($1, $2)", [id, { type: "ladder", rule_key: "false_reporting", penalty: "warning" }]);
    expect(await raw(`select penalty_type, rule_key from public.moderation_actions where target_user_id = $1`, [u])).toEqual([
      { penalty_type: "warning", rule_key: "false_reporting" },
    ]);
  });

  it.each([
    { type: "remove_content", rule_key: "spam" },
    { type: "send_media" },
    { type: "direct", rule_key: "physical_threat" },
    { type: "ladder", rule_key: "harassment" },
  ])(
    "refuses %j",
    async (d) => {
      const { id } = await opened();
      await expect(call("case_decide($1, $2)", [id, d])).rejects.toThrow(/pattern case takes/);
    }
  );
});

it("case_get lists the subject's recent decided reports as adminCaseView does, and logs it as a reporter reveal", async () => {
  const { u, target } = await crossing();
  await file(u, target, 1, "false_report");
  await file(u, target, 1, "content_removed");
  const p = randomUUID();
  await insertPublicPost(db.raw, p, target, "photo");
  await raw(
    `insert into public.media_items (post_id, uploader_id, storage_path, classification, classified_at,
       sex_level, violence_level, religion_level, addictions_level) values ($1, $2, 'x.jpg', 'general', now(), 0, 0, 0, 0)`,
    [p, target]
  );
  await raw(`insert into public.reports (reporter_id, target_type, target_id, category) values ($1, 'post', $2, 'contains_women')`, [u, p]);
  await raw(`update moderation.review_queue set status = 'resolved' where reporter_id = $1`, [u]);
  // A private message's sender is never named.
  const conv = randomUUID();
  await raw(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3)`, [conv, target, u]);
  const [m] = await raw<{ id: string }>(`insert into public.messages (conversation_id, sender_id, text) values ($1, $2, 'hi') returning id`, [conv, target]);
  const [mr] = await raw<{ id: string }>(
    `insert into public.reports (reporter_id, target_type, target_id, category) values ($1, 'message', $2, 'spam') returning id`,
    [u, m!.id]
  );
  await raw(`update moderation.conduct_cases set status = 'resolved', resolved_at = now(), resolution = 'dismissed' where report_id = $1`, [mr!.id]);
  await file(u, target, 1, null); // undecided: counted, not listed
  await run();
  await file(u, target, 1, "dismissed"); // after the case opened: outside its window
  const [c] = await patterns(u);
  const view = await call("case_get($1)", [c!.id]);
  expect(view.pattern_reports_pending).toBe(1);
  expect(view.pattern_reports).toHaveLength(10);
  expect(view.pattern_reports.slice(0, 5).map((r: J) => [r.category, r.outcome, r.target_name])).toEqual([
    ["spam", "dismissed", null],
    ["contains_women", "dismissed_no_women", "u"],
    ["spam", "upheld_removed", "u"],
    ["spam", "false_report", "u"],
    ["spam", "dismissed", "u"],
  ]);
  expect(view.pattern_false_reporting).toEqual({ open_cases: 0, active_strikes: 0 });
  expect(view.pattern).toMatchObject({ reports_filed: 15, reports_dismissed: 13, reports_upheld: 1 });

  const patternReports = (
    await raw(
      `select x.id, x.created_at, x.category, x.target_type, moderation.report_outcome(x) as outcome,
              (select t.display_name from public.profiles t where t.id = moderation.report_target_user(x)) as target_name
         from public.reports x
        where x.reporter_id = $1 and x.created_at >= ($2::jsonb ->> 'since')::timestamptz and x.created_at <= $3`,
      [u, c!.pattern, c!.created_at]
    )
  ).map((r) => ({ id: r.id, createdAt: r.created_at, category: r.category, targetType: r.target_type, targetName: r.target_name, outcome: r.outcome }));
  const rec: CaseRecord = { id: c!.id, subjectUserId: u, text: null, media: [], reporterId: null, reporterReportsLast30d: 0, reporterDismissedRatio: 0, patternReports };
  expect({
    pendingCount: view.pattern_reports_pending,
    rows: view.pattern_reports.map((r: J) => ({ day: r.day, category: r.category, targetName: r.target_name, outcome: r.outcome })),
  }).toEqual(adminCaseView(rec).patternReports);

  const audit = await raw(`select detail, reason from moderation.audit_log where action = 'case.reveal_reporter' and target_id = $1`, [c!.id]);
  expect(audit).toEqual([{ reason: "abuse pattern review", detail: { report_cases: expect.any(Array) } }]);
  // The 10 rows shown, less the contains_women media report (no case).
  expect(await raw(`select count(*)::int as n from moderation.conduct_cases where id = any($1) and reporter_id = $2`, [audit[0]!.detail.report_cases, u]))
    .toEqual([{ n: 9 }]);
});
