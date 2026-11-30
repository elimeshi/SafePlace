/**
 * Console admin API and penalty appeals (migration 20261122100500; Phase 8
 * plan §3.4, §4.2; ADRs 0022–0024). Admins judge people without seeing media:
 * the case view is adminCaseView (parity), the ladder mirrors ladderProposal,
 * appeals mirror canDecideAppeal. The phone side (my_account_restriction,
 * appeal_penalty) is also driven through api-client in api-client-flows.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminCaseView, ladderProposal, type CaseRecord, type PenaltyType } from "@safeplace/visibility-policy";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost, seedFixtures } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const LADDER: PenaltyType[] = ["warning", "suspension_24h", "suspension_7d", "permanent_ban"];

let db: TestDb;
const raw = <T = J>(sql: string, p: unknown[] = []) => db.raw.query<T>(sql, p).then((r) => r.rows);
/** `select console.<expr>` as a staff account; returns the scalar. */
const call = <T = J>(staff: string, expr: string, p: unknown[] = [], aal: "aal1" | "aal2" = "aal2") =>
  db.asStaff(staff, (q) => q.query<{ r: T }>(`select console.${expr} as r`, p), { aal }).then((r) => r.rows[0]!.r);
const list = (staff: string, expr: string, p: unknown[] = []) =>
  db.asStaff(staff, (q) => q.query<J>(`select * from console.${expr}`, p)).then((r) => r.rows);
const asUser = <T = J>(u: string, sql: string, p: unknown[] = []) =>
  db.asUser(u, (q) => q.query<T>(sql, p)).then((r) => r.rows);

async function user(name: string): Promise<string> {
  const id = randomUUID();
  await raw(
    `insert into auth.users (id, email, raw_user_meta_data)
     values ($1, $2, jsonb_build_object('gender', 'male', 'display_name', $3::text))`,
    [id, `${id}@t.test`, name]
  );
  return id;
}
async function post(author: string, text = "hello"): Promise<string> {
  const id = randomUUID();
  await insertPublicPost(db.raw, id, author, text);
  return id;
}
/** A report filed through the real path; returns the conduct case it opened. */
async function report(reporter: string, type: string, target: string, category = "harassment"): Promise<string> {
  const [r] = await asUser<{ id: string }>(
    reporter,
    `insert into public.reports (reporter_id, target_type, target_id, category, free_text_explanation)
     values ($1, $2, $3, $4, 'note') returning id`,
    [reporter, type, target, category]
  );
  return (await raw<{ id: string }>(`select id from moderation.conduct_cases where report_id = $1`, [r!.id]))[0]!.id;
}
/** `active` live strikes, plus one expired and one overturned that must not count. */
async function strikes(u: string, active: number): Promise<void> {
  const rows = [
    ...Array.from({ length: active }, () => ["now() + interval '30 days'", "none"]),
    ["now() - interval '1 day'", "none"],
    ["now() + interval '30 days'", "overturned"],
  ];
  for (const [exp, st] of rows) {
    await raw(
      `insert into public.moderation_actions (target_user_id, decided_by_moderator_id, reason, rule_violated,
         penalty_type, rule_key, strike_expires_at, appeal_status)
       values ($1, $2, 'x', 'spam', 'warning', 'spam', ${exp}, '${st}')`,
      [u, STAFF.admin]
    );
  }
}
const decide = async (staff: string, caseId: string, d: J) => {
  await call(staff, "case_take($1)", [caseId]);
  return call(staff, "case_decide($1, $2::jsonb)", [caseId, JSON.stringify(d)]);
};
const restriction = (u: string) =>
  asUser<{ r: J }>(u, `select public.my_account_restriction() as r`).then((r) => r[0]!.r);
const appeal = (u: string, actionId: string, note = "please") =>
  asUser<{ r: string }>(u, `select public.appeal_penalty($1, $2) as r`, [actionId, note]).then((r) => r[0]!.r);
const profile = async (u: string) =>
  (await raw<J>(`select account_status, suspended_until from public.profiles where id = $1`, [u]))[0]!;

let reporter: string;
beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  reporter = await user("reporter");
});
afterAll(async () => {
  await db.close();
});

describe("role gates", () => {
  it.each([
    ["reviewer", STAFF.reviewer, "cases_list()", "aal2"],
    ["admin at aal1", STAFF.admin, "cases_list()", "aal1"],
    ["admin releasing a hold", STAFF.admin, "legal_hold_release(gen_random_uuid(), 'r')", "aal2"],
  ] as const)("%s is refused", async (_n, who, expr, aal) => {
    await expect(call(who, expr, [], aal)).rejects.toThrow(/staff access denied/);
  });
});

describe("ladder", () => {
  it.each([0, 1, 2, 3, 5])("%i active strikes: SQL proposal mirrors ladderProposal", async (n) => {
    const u = await user(`l${n}`);
    await strikes(u, n);
    const [r] = await raw<{ p: string }>(`select moderation.ladder_proposal($1) as p`, [u]);
    expect(r!.p).toBe(ladderProposal(n, LADDER));
  });

  it.each([
    [{ type: "ladder", rule_key: "spam", penalty: "suspension_7d" }, /above the ladder proposal/],
    [{ type: "ladder", rule_key: "spam", penalty: "warning" }, /needs a reason/],
    [{ type: "ladder", rule_key: "severe_harassment" }, /not on the ladder track/],
    [{ type: "direct", rule_key: "physical_threat", penalty: "warning" }, /not allowed for this rule/],
    [{ type: "direct", rule_key: "minors_risk" }, /needs the authorities record/],
    [{ type: "direct", rule_key: "minors_risk", authority: { agency: "police", reported_on: "2026-11-01" }, confirm_name: "refused" }, /needs agency, a reference/],
    [{ type: "nope" }, /decision type/],
  ])("refuses %j", async (d, err) => {
    const u = await user("refused");
    await strikes(u, 1); // proposal: suspension_24h
    const c = await report(reporter, "post", await post(u));
    await expect(decide(STAFF.admin, c, d)).rejects.toThrow(err);
  });

  it("records the proposal with a strike and enforces it; lower is allowed with a reason", async () => {
    const u = await user("suspendee");
    await strikes(u, 1);
    const out = await decide(STAFF.admin, await report(reporter, "post", await post(u, "rude words")), {
      type: "ladder",
      rule_key: "harassment",
    });
    const [a] = await raw<J>(`select * from public.moderation_actions where id = $1`, [out.action_id]);
    expect(a).toMatchObject({ penalty_type: "suspension_24h", rule_key: "harassment" });
    expect(a!.strike_expires_at.getTime()).toBeGreaterThan(Date.now() + 89 * 86_400_000);
    expect(await restriction(u)).toMatchObject({
      state: "suspended",
      action_id: out.action_id,
      rule_key: "harassment",
      content_ref: { kind: "post", excerpt: "rude words", media: false },
      appeal_state: "none",
    });

    const lower = await decide(STAFF.admin, await report(reporter, "post", await post(u)), {
      type: "ladder",
      rule_key: "spam",
      penalty: "warning",
      reason: "first time in this rule",
    });
    expect(lower.resolution).toBe("penalized");
    // The admin's free-text reason stays staff-side (P7).
    await expect(asUser(u, `select reason from public.moderation_actions where id = $1`, [lower.action_id])).rejects.toThrow(/permission denied/);
  });
});

describe("permanent ban, appeal, overturn", () => {
  it("a ladder ban needs the exact name; a ban appeal needs a senior; overturn restores everything", async () => {
    const u = await user("Moshe Cohen");
    await strikes(u, 3);
    const p = await post(u, "bad");
    const c = await report(reporter, "post", p);
    const d = { type: "ladder", rule_key: "harassment", remove_content: true };
    for (const name of [undefined, "moshe cohen"]) {
      await expect(decide(STAFF.admin, c, { ...d, confirm_name: name })).rejects.toThrow(/display name typed exactly/);
    }
    const out = await decide(STAFF.admin, c, { ...d, confirm_name: "Moshe Cohen" });
    expect((await profile(u)).account_status).toBe("banned");
    expect((await raw<J>(`select removed_at from public.posts where id = $1`, [p]))[0]!.removed_at).not.toBeNull();
    expect(await restriction(u)).toMatchObject({ state: "banned", until: null, action_id: out.action_id });

    const appealId = await appeal(u, out.action_id); // allowed while banned
    await expect(appeal(u, out.action_id)).rejects.toThrow(/already appealed/);
    expect(await restriction(u)).toMatchObject({ appeal_state: "pending" });
    await call(STAFF.admin, "case_take($1)", [appealId]);
    await expect(call(STAFF.admin, "appeal_decide($1, 'overturn')", [appealId])).rejects.toThrow(/senior admin/);
    await call(STAFF.admin, "case_release($1)", [appealId]);
    await call(STAFF.senior, "case_take($1)", [appealId]);
    await call(STAFF.senior, "appeal_decide($1, 'overturn')", [appealId]);

    expect((await profile(u)).account_status).toBe("active");
    expect((await raw<J>(`select removed_at from public.posts where id = $1`, [p]))[0]!.removed_at).toBeNull();
    expect((await raw<J>(`select moderation.active_strikes($1) as n`, [u]))[0]!.n).toBe(3);
    expect((await restriction(u)).state).toBe("none");
  });

  it.each([
    { type: "direct", rule_key: "physical_threat" },
    { type: "direct", rule_key: "severe_harassment", penalty: "permanent_ban" },
    { type: "direct", rule_key: "minors_risk", authority: { agency: "police", reported_on: "2026-11-01", reference: "R-1" } },
  ])("a direct ban needs the exact name too: %j", async (d) => {
    const u = await user("Dan Levi");
    const c = await report(reporter, "post", await post(u));
    for (const name of [undefined, "dan levi"]) {
      await expect(decide(STAFF.admin, c, { ...d, confirm_name: name })).rejects.toThrow(/display name typed exactly/);
    }
    await decide(STAFF.admin, c, { ...d, confirm_name: "Dan Levi" });
    expect((await profile(u)).account_status).toBe("banned");
  });

  it("reduce replaces the action and keeps the strike", async () => {
    const u = await user("reduced");
    await strikes(u, 2);
    const out = await decide(STAFF.admin, await report(reporter, "post", await post(u)), { type: "ladder", rule_key: "spam" });
    expect((await profile(u)).suspended_until).not.toBeNull(); // suspension_7d
    const appealId = await appeal(u, out.action_id);
    await call(STAFF.admin, "case_take($1)", [appealId]);
    await expect(call(STAFF.admin, "appeal_decide($1, 'reduce', 'permanent_ban')", [appealId])).rejects.toThrow(/lower penalty/);
    const res = await call(STAFF.admin, "appeal_decide($1, 'reduce', 'warning', 'context')", [appealId]);
    const acts = await raw<J>(
      `select id, penalty_type, appeal_status, reduced_to_action_id, strike_expires_at > now() as strike
         from public.moderation_actions where id in ($1, $2)`,
      [out.action_id, res.new_action_id]
    );
    expect(acts.find((a) => a.id === out.action_id)).toMatchObject({ appeal_status: "overturned", reduced_to_action_id: res.new_action_id });
    expect(acts.find((a) => a.id === res.new_action_id)).toMatchObject({ penalty_type: "warning", appeal_status: "upheld", strike: true });
    expect((await profile(u)).suspended_until).toBeNull();
    await expect(appeal(u, res.new_action_id)).rejects.toThrow(/already appealed/);
  });
});

describe("direct minors_risk", () => {
  it("bans, holds the content and records the authorities report", async () => {
    const u = await user("minors");
    const p = await post(u);
    const out = await decide(STAFF.admin, await report(reporter, "post", p, "dangerous_content"), {
      type: "direct",
      rule_key: "minors_risk",
      authority: { agency: "police", reported_on: "2026-11-01", reference: "R-17" },
      confirm_name: "minors",
    });
    expect((await profile(u)).account_status).toBe("banned");
    expect(await raw(`select post_id from moderation.legal_holds where id = any($1::uuid[])`, [out.legal_hold_ids])).toEqual([{ post_id: p }]);
    expect(await raw(`select reference from moderation.authority_reports where id = $1`, [out.authority_report_id])).toEqual([{ reference: "R-17" }]);
  });
});

describe("message context", () => {
  it("5 earlier by default, more only with a reason, media as chips, the other party anonymized", async () => {
    const u = await user("sender");
    const conv = randomUUID();
    await raw(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3)`, [conv, u, reporter]);
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) {
      const [m] = await raw<{ id: string }>(
        `insert into public.messages (conversation_id, sender_id, text, created_at)
         values ($1, $2, $3, now() - make_interval(mins => 100 - $4::int)) returning id`,
        [conv, i % 2 ? reporter : u, `m${i}`, i]
      );
      ids.push(m!.id);
    }
    await raw(
      `insert into public.media_items (message_id, uploader_id, storage_path, classification, classified_at,
                                       sex_level, violence_level, religion_level, addictions_level)
       values ($1, $2, 'secret/path.jpg', 'general', now(), 0, 0, 0, 0)`,
      [ids[18], u]
    );
    const c = await report(reporter, "message", ids[18]!);

    const five = await call(STAFF.admin, "case_message_context($1)", [c]);
    expect(five.has_more).toBe(true);
    expect(five.messages.map((m: J) => m.text)).toEqual(["m13", "m14", "m15", "m16", "m17", "m18"]);
    expect(five.messages.map((m: J) => m.from)).toEqual(["other", "subject", "other", "subject", "other", "subject"]);
    expect(five.messages[5]).toMatchObject({ reported: true, media: [{ levels: { sex: 0 }, removed: false }] });
    expect(JSON.stringify(five)).not.toMatch(/secret|path|storage/);
    // The other party (here the reporter) has no message id, and their content id finds nobody.
    expect(five.messages.filter((m: J) => m.from === "other").map((m: J) => m.id)).toEqual([null, null, null]);
    expect(await list(STAFF.admin, "user_search($1)", [ids[17]])).toEqual([]);

    await expect(call(STAFF.admin, "case_message_context($1, 15)", [c])).rejects.toThrow(/needs a reason/);
    await expect(call(STAFF.admin, "case_message_context($1, 25, 'r')", [c])).rejects.toThrow(/10 at a time/);
    await expect(call(STAFF.admin, "case_message_context($1, 12, 'r')", [c])).rejects.toThrow(/5, 15, 25/);
    const more = await call(STAFF.admin, "case_message_context($1, 15, 'pattern check')", [c]);
    expect(more.messages).toHaveLength(16);
    expect(await raw(`select reason from moderation.audit_log where action = 'case.message_context' and target_id = $1 and reason is not null`, [c])).toEqual([
      { reason: "pattern check" },
    ]);

    // Unsent by its sender: the flag stays, the text never reaches an admin.
    await raw(`update public.messages set deleted_for_everyone = true where id = $1`, [ids[18]]);
    expect((await call(STAFF.admin, "case_message_context($1)", [c])).messages[5]).toMatchObject({ text: null, deleted_for_everyone: true });
    expect((await call(STAFF.admin, "case_get($1)", [c])).text).toBeNull();
  });
});

describe("grouped decision and false report", () => {
  it("resolves the selected siblings only, and a false report opens a case against the reporter", async () => {
    const u = await user("grouped");
    const p = await post(u);
    const [a, b, c] = [await report(reporter, "post", p), await report(reporter, "post", p, "spam"), await report(reporter, "post", p)];
    await call(STAFF.admin, "case_take($1)", [a]);
    const view = await call(STAFF.admin, "case_get($1)", [a]);
    expect(view.sibling_reports.map((s: J) => s.id).sort()).toEqual([b, c].sort());
    await expect(call(STAFF.admin, "case_decide($1, $2::jsonb)", [a, JSON.stringify({ type: "dismiss", also_resolve: [randomUUID()] })])).rejects.toThrow(
      /not an open report on the same target/
    );
    const out = await call(STAFF.admin, "case_decide($1, $2::jsonb)", [a, JSON.stringify({ type: "false_report", also_resolve: [b] })]);
    const st = await raw<J>(`select id, status, resolution from moderation.conduct_cases where id = any($1::uuid[])`, [[a, b, c]]);
    expect(Object.fromEntries(st.map((s) => [s.id, `${s.status}/${s.resolution}`]))).toEqual({
      [a]: "resolved/false_report",
      [b]: "resolved/dismissed",
      [c]: "pending/null",
    });
    expect(await raw(`select kind, subject_user_id, report_category from moderation.conduct_cases where id = $1`, [out.new_case_id])).toEqual([
      { kind: "report", subject_user_id: reporter, report_category: "false_reporting" },
    ]);
    expect(await raw(`select reason from moderation.audit_log where action = 'case.reveal_reporter' and target_id = $1`, [a])).toEqual([
      { reason: "false_report decision" },
    ]);
  });
});

describe("case_get", () => {
  it("matches adminCaseView (chips, no paths, reporter as numbers), then falls back to the snapshot", async () => {
    const u = await user("parity");
    const p = await post(u, "the text");
    await raw(
      `insert into public.media_items (post_id, uploader_id, storage_path, classification, classified_at,
                                       sex_level, violence_level, religion_level, addictions_level)
       values ($1, $2, 'u/a.jpg', 'contains_women', now(), 1, 0, 0, 0), ($1, $2, 'u/b.jpg', 'pending_review', null, null, null, null, null)`,
      [p, u]
    );
    const c = await report(reporter, "post", p);
    const view = await call(STAFF.admin, "case_get($1)", [c]);

    const media = await raw<J>(`select id, storage_path, classification, sex_level from public.media_items where post_id = $1 order by created_at, id`, [p]);
    const rec: CaseRecord = {
      id: c,
      subjectUserId: u,
      text: "the text",
      media: media.map((m) => ({
        id: m.id,
        storagePath: m.storage_path,
        removed: false,
        levels: m.classification === "contains_women" ? { sex: m.sex_level, violence: 0, religion: 0, addictions: 0 } : null,
      })),
      reporterId: reporter,
      reporterReportsLast30d: Number((await raw<J>(`select count(*) as n from public.reports where reporter_id = $1`, [reporter]))[0]!.n),
      reporterDismissedRatio: view.reporter.dismissed_ratio,
    };
    expect({
      id: view.id,
      subjectUserId: view.subject_user_id,
      text: view.text,
      media: view.media,
      reporter: { hidden: view.reporter.hidden, reportsLast30d: view.reporter.reports_last_30d, dismissedRatio: view.reporter.dismissed_ratio },
    }).toEqual(adminCaseView(rec));
    expect(JSON.stringify(view)).not.toMatch(/u\/a\.jpg|u\/b\.jpg|storage|path|reporter_id/);

    // Deleted by its owner under a hold: kept and labelled; once released and purged: the snapshot.
    const hold = await call<string>(STAFF.admin, "legal_hold_set('post', $1, 'evidence')", [p]);
    await asUser(u, `delete from public.posts where id = $1`, [p]);
    expect(await call(STAFF.admin, "case_get($1)", [c])).toMatchObject({ content: { deleted: false, deleted_by_owner: true } });
    await call(STAFF.senior, "legal_hold_release($1, 'done')", [hold]);
    await raw(`select moderation.purge_removed_media()`);
    expect(await call(STAFF.admin, "case_get($1)", [c])).toMatchObject({
      text: "the text",
      content: { kind: "post", deleted: true, deleted_by_owner: false },
    });
  });
});

describe("restored media goes back to an admin (security review P4/P9)", () => {
  /** A reviewer's prohibited verdict through the review API; returns the media and its conduct case. */
  async function prohibited(u: string) {
    const [m] = await raw<{ id: string }>(
      `insert into public.media_items (post_id, uploader_id, storage_path, classification)
       values ($1, $2, $3, 'pending_review') returning id`,
      [await post(u), u, `${u}/x`]
    );
    const [t] = await raw<{ id: string }>(
      `insert into moderation.review_queue (reason, media_item_id, subject_user_id) values ('ai_medium_confidence', $1, $2) returning id`,
      [m!.id, u]
    );
    await call(STAFF.reviewer, "review_claim($1)", [t!.id]);
    await call(STAFF.reviewer, `review_decide($1, '{"prohibited":"sex"}')`, [t!.id]);
    const [c] = await raw<{ id: string }>(`select id from moderation.conduct_cases where kind = 'prohibited_media' and subject_user_id = $1`, [u]);
    return { m: m!.id, c: c!.id };
  }
  /** The uploader's classification appeal, decided "not prohibited" by a second reviewer. */
  async function restore(u: string, m: string) {
    await asUser(u, `select public.appeal_classification($1, 'not prohibited')`, [m]);
    const [t] = await raw<{ id: string }>(`select id from moderation.review_queue where media_item_id = $1 and reason = 'ai_classification_appeal'`, [m]);
    await call(STAFF.reviewer2, "review_claim($1)", [t!.id]);
    await call(STAFF.reviewer2, `review_decide($1, '{"levels":{"sex":0,"violence":0,"religion":0,"addictions":0}}')`, [t!.id]);
  }

  it("a ban stands until a senior admin decides the system-opened appeal", async () => {
    const u = await user("restored-ban");
    const { m, c } = await prohibited(u);
    expect(await call(STAFF.admin, "case_get($1)", [c])).toMatchObject({ prohibited: { group: "sex" }, media: [{ id: m, levels: null, removed: true }] });
    const out = await decide(STAFF.admin, c, { type: "direct", rule_key: "physical_threat", confirm_name: "restored-ban" });
    await restore(u, m);

    expect((await profile(u)).account_status).toBe("banned");
    const [ac] = await raw<J>(`select id, lane, appeal_note, pattern from moderation.conduct_cases where appeal_action_id = $1`, [out.action_id]);
    expect(ac).toMatchObject({ lane: "appeals", appeal_note: "media restored on classification appeal", pattern: { system: true, media_restored: true, media_item_id: m } });
    expect(await restriction(u)).toMatchObject({ state: "banned", appeal_state: "pending" });
    await call(STAFF.admin, "case_take($1)", [ac!.id]);
    await expect(call(STAFF.admin, "appeal_decide($1, 'overturn')", [ac!.id])).rejects.toThrow(/senior admin/);
    await call(STAFF.admin, "case_release($1)", [ac!.id]);
    await call(STAFF.senior, "case_take($1)", [ac!.id]);
    await call(STAFF.senior, "appeal_decide($1, 'overturn')", [ac!.id]);
    expect((await profile(u)).account_status).toBe("active");
    expect(await raw(`select action from moderation.audit_log where action = 'penalty.media_restored_review' and target_id = $1`, [m])).toHaveLength(1);
  });

  it("an appeal already pending is flagged, not duplicated; the suspension stands", async () => {
    const u = await user("restored-appealed");
    await strikes(u, 1);
    const { m, c } = await prohibited(u);
    const out = await decide(STAFF.admin, c, { type: "ladder", rule_key: "prohibited_media" });
    expect(await restriction(u)).toMatchObject({ state: "suspended", content_ref: { kind: "post", media: true } });
    const mine = await appeal(u, out.action_id);
    await restore(u, m);
    expect(await raw<J>(`select id, pattern ->> 'media_restored' as flag from moderation.conduct_cases where appeal_action_id = $1`, [out.action_id])).toEqual([
      { id: mine, flag: "true" },
    ]);
    expect((await profile(u)).suspended_until).not.toBeNull();
  });
});

it("overturning one action keeps text another standing action removed (P2)", async () => {
  const u = await user("two-removals");
  const p = await post(u, "bad");
  const [c1, c2] = [await report(reporter, "post", p), await report(reporter, "post", p, "spam")];
  await decide(STAFF.admin, c1, { type: "remove_content", rule_key: "spam" });
  const a2 = await decide(STAFF.admin, c2, { type: "ladder", rule_key: "harassment", remove_content: true });
  const ac = await appeal(u, a2.action_id);
  await call(STAFF.admin, "case_take($1)", [ac]);
  await call(STAFF.admin, "appeal_decide($1, 'overturn')", [ac]);
  expect((await raw<J>(`select removed_at from public.posts where id = $1`, [p]))[0]!.removed_at).not.toBeNull();
});

describe("user page and audit log", () => {
  it("user_get gives numbers, never follower or membership lists", async () => {
    const u = await user("popular");
    const fan = await user("fan");
    await raw(`insert into public.follows (follower_id, followed_id) values ($1, $2)`, [fan, u]);
    const g = await raw<{ id: string }>(`select id from public.groups limit 1`);
    await raw(`insert into public.group_members (group_id, user_id) values ($1, $2)`, [g[0]!.id, u]);
    const page = await call(STAFF.admin, "user_get($1)", [u]);
    expect(Object.keys(page).sort()).toEqual(
      ["actions", "account_status", "active_strikes", "cases", "counts", "created_at", "display_name", "id", "ladder_proposal", "legal_holds", "state", "suspended_until"].sort()
    );
    expect(JSON.stringify(page)).not.toContain(fan);
    expect(JSON.stringify(page)).not.toContain(g[0]!.id);
    expect(await list(STAFF.admin, "user_search($1)", ["popular"])).toEqual([expect.objectContaining({ user_id: u, matched: "name" })]);
  });

  it("audit_list is scoped by role", async () => {
    await raw(`select moderation.audit($1, 'reviewer', 'review.decide', 'review_task', 't', null, null)`, [STAFF.reviewer]);
    const actors = async (who: string) => new Set((await list(who, "audit_list(p_limit => 500)")).map((r) => `${r.actor_id === who ? "me" : "other"}:${r.action.split(".")[0]}`));
    expect([...(await actors(STAFF.reviewer))].every((s) => s.startsWith("me:"))).toBe(true);
    const admin = await actors(STAFF.admin);
    expect(admin.has("other:review")).toBe(false);
    expect(admin.has("other:case")).toBe(true); // the senior's appeal decision is a conduct entry
    expect(await actors(STAFF.senior)).toContain("other:review");
  });
});

describe("lab fields: names, context, numbers, notes", () => {
  it("cases_list and case_get carry what the lab shows; case_note needs a held case", async () => {
    const author = await user("Post Author");
    const u = await user("Commenter");
    await strikes(u, 1);
    const [cm] = await raw<{ id: string }>(
      `insert into public.comments (post_id, author_id, text) values ($1, $2, $3) returning id`,
      [await post(author), u, "y".repeat(100)]
    );
    const [c1, c2] = [await report(reporter, "comment", cm!.id), await report(reporter, "comment", cm!.id)];
    await call(STAFF.senior, "case_take($1)", [c1]);

    const row = (await list(STAFF.admin, "cases_list()")).find((r) => r.id === c1)!;
    expect(row).toMatchObject({ excerpt: "y".repeat(80), audience: "public", sibling_count: 1, taken_by_name: "senior", prohibited_group: null });

    // Notes: allowed on a case someone holds (here another admin), refused on a free one.
    await call(STAFF.admin, "case_note($1, 'context for the senior')", [c1]);
    await expect(call(STAFF.admin, "case_note($1, 'x')", [c2])).rejects.toThrow(/take the case first/);
    await expect(call(STAFF.admin, "case_note($1, '  ')", [c1])).rejects.toThrow(/1–1000/);

    const view = await call(STAFF.admin, "case_get($1)", [c1]);
    expect(view.content.context).toEqual({ audience: "public", group_name: null, post_author_name: "Post Author" });
    expect(view.ladder).toEqual(LADDER);
    expect(view.notes).toEqual([expect.objectContaining({ by_name: "admin", text: "context for the senior" })]);
    expect(view.subject).toMatchObject({ reports_90d: { received: 2, received_upheld: 0 } });
    expect(view.subject.last_decisions).toHaveLength(3);
    expect(view.subject.next_strike_expiry).not.toBeNull();
  });

  it("prohibited verdict, appeal decider, user page and audit names", async () => {
    const u = await user("verdict");
    const [m] = await raw<{ id: string }>(
      `insert into public.media_items (post_id, uploader_id, storage_path, classification)
       values ($1, $2, $3, 'pending_review') returning id`,
      [await post(u), u, `${u}/x`]
    );
    const [t] = await raw<{ id: string }>(
      `insert into moderation.review_queue (reason, media_item_id, subject_user_id) values ('ai_prohibited_content', $1, $2) returning id`,
      [m!.id, u]
    );
    await call(STAFF.reviewer, "review_claim($1)", [t!.id]);
    await call(STAFF.reviewer, `review_decide($1, '{"prohibited":"violence"}')`, [t!.id]);
    const [c] = await raw<{ id: string }>(`select id from moderation.conduct_cases where kind = 'prohibited_media' and subject_user_id = $1`, [u]);
    expect((await call(STAFF.admin, "case_get($1)", [c!.id])).prohibited).toMatchObject({
      group: "violence",
      reviewer_name: "reviewer",
      source: "ai_prohibited_content",
      copies: 0,
    });
    const out = await decide(STAFF.admin, c!.id, { type: "direct", rule_key: "physical_threat", confirm_name: "verdict" });
    const ac = await appeal(u, out.action_id);
    expect((await call(STAFF.admin, "case_get($1)", [ac])).appeal).toMatchObject({ decided_by_name: "admin", requires_senior: true });

    const page = await call(STAFF.admin, "user_get($1)", [u]);
    expect(page.actions[0]).toMatchObject({ decided_by_name: "admin", content_removed: false });
    expect(page.counts).toMatchObject({ reports_filed_90d: 0 });

    const rows = await list(STAFF.admin, "audit_list(p_target_id => $1, p_limit => 500)", [ac]);
    expect(rows.find((r) => r.actor_id === STAFF.admin)?.actor_name).toBe("admin");
    expect(await list(STAFF.admin, "audit_list(p_target_id => $1, p_from => now() + interval '1 day')", [ac])).toEqual([]);
  });
});
