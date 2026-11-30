/**
 * Contract tests (Phase 8a Task 10): the console's admin wrapper
 * (apps/moderation-console/src/api/admin.ts) against the real console.* SQL in
 * PGlite, as seeded staff with a staff JWT. Proves RPC and argument names,
 * the result shapes the admin screens read, and the error codes they branch on.
 * The rules themselves are covered in console-admin.test.ts.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@safeplace/api-client";
import {
  AdminError,
  type AbusePattern,
  type PatternReport,
  DEFAULT_LADDER,
  supabaseAdminApi,
  type AdminApi,
  type AdminCase,
  type AdminErrorCode,
  type AuditRow,
  type CaseRow,
  type MediaChip,
  type TranscriptMessage,
  type UserHit,
  type UserPage,
} from "@safeplace/moderation-console/src/api/admin";
import {
  SettingsError,
  supabaseSettingsApi,
  type ConfigSnapshot,
  type SettingsErrorCode,
  type SlaPause,
  type StaffMember,
} from "@safeplace/moderation-console/src/api/settings";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost, seedFixtures } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";
import { pgliteClient } from "../supabase-adapter";

let db: TestDb;
let admin: AdminApi;
let senior: AdminApi;
let reporter: string;
const raw = <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => db.raw.query<T>(sql, p).then((r) => r.rows);
const api = (who: string) => supabaseAdminApi(pgliteClient(db, who, {}));

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  admin = api(STAFF.admin);
  senior = api(STAFF.senior);
  reporter = await user("reporter");
});
afterAll(async () => {
  await db.close();
});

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
/** A report filed through the real path (as the reporter); returns the conduct case it opened. */
async function report(type: string, target: string): Promise<string> {
  const { rows } = await db.asUser(reporter, (q) =>
    q.query<{ id: string }>(
      `insert into public.reports (reporter_id, target_type, target_id, category, free_text_explanation)
       values ($1, $2, $3, 'harassment', 'note') returning id`,
      [reporter, type, target]
    )
  );
  return (await raw<{ id: string }>(`select id from moderation.conduct_cases where report_id = $1`, [rows[0]!.id]))[0]!.id;
}
async function strikes(u: string, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await raw(
      `insert into public.moderation_actions (target_user_id, decided_by_moderator_id, reason, rule_violated,
         penalty_type, rule_key, strike_expires_at)
       values ($1, $2, 'x', 'spam', 'warning', 'spam', now() + interval '30 days')`,
      [u, STAFF.admin]
    );
  }
}
const penalty = async (caseId: string) =>
  (await raw<{ penalty_type: string }>(`select penalty_type from public.moderation_actions where case_id = $1`, [caseId]))[0]
    ?.penalty_type;

// The compiler forces each list to name every field of the wrapper's type, so
// a renamed or dropped SQL key fails here rather than on a screen.
const keys = <T>(o: Record<keyof T, true>) => Object.keys(o).sort();
const sorted = (o: object | null | undefined) => Object.keys(o ?? {}).sort();
const CASE_ROW_KEYS = keys<CaseRow>({
  id: true, kind: true, lane: true, status: true, created_at: true, sla_due_at: true, resolved_at: true,
  resolution: true, subject_user_id: true, subject_name: true, target_kind: true, report_category: true,
  rule_key: true, appeal_penalty: true, media_count: true, taken: true, taken_by_me: true, taken_until: true,
  excerpt: true, audience: true, sibling_count: true, taken_by_name: true, prohibited_group: true, pattern: true,
  sla_state: true,
});
const CASE_KEYS = keys<AdminCase>({
  id: true, kind: true, lane: true, status: true, created_at: true, sla_due_at: true, resolved_at: true,
  resolution: true, taken: true, taken_by_me: true, taken_until: true, subject_user_id: true, subject: true,
  target_kind: true, content: true, text: true, media: true, media_waiting: true, report: true, reporter: true,
  prohibited: true, appeal: true, pattern: true, pattern_reports: true, pattern_reports_pending: true, pattern_false_reporting: true, sibling_reports: true, ladder: true, notes: true,
});
const PATTERN_KEYS = keys<AbusePattern>({
  reports_filed: true, reports_dismissed: true, reports_upheld: true, dismissed_ratio: true, users_reported: true,
  top_user_reports: true, message_requests_sent: true, window_days: true, since: true, thresholds: true,
});
const PATTERN_REPORT_KEYS = keys<PatternReport>({ day: true, category: true, target_name: true, outcome: true });
const SUBJECT_KEYS = keys<NonNullable<AdminCase["subject"]>>({
  display_name: true, account_status: true, suspended_until: true, active_strikes: true, ladder_proposal: true,
  actions_total: true, open_cases: true, created_at: true, next_strike_expiry: true, last_decisions: true,
  reports_90d: true,
});
const CONTENT_KEYS = keys<NonNullable<AdminCase["content"]>>({
  kind: true, id: true, created_at: true, removed: true, deleted: true, deleted_by_owner: true, context: true,
});
const APPEAL_KEYS = keys<NonNullable<AdminCase["appeal"]>>({
  action_id: true, penalty_type: true, rule_key: true, decided_at: true, ends_at: true, strike_expires_at: true,
  appeal_status: true, note: true, content_ref: true, origin_case_id: true, requires_senior: true,
  decided_by_name: true,
});
const CHIP_KEYS = keys<MediaChip>({ id: true, levels: true, removed: true });
const MESSAGE_KEYS = keys<TranscriptMessage>({
  id: true, from: true, created_at: true, text: true, reported: true, deleted: true, removed: true,
  deleted_for_everyone: true, deleted_by_owner: true, media: true,
});
const USER_KEYS = keys<UserPage>({
  id: true, display_name: true, account_status: true, created_at: true, state: true, suspended_until: true,
  active_strikes: true, ladder_proposal: true, actions: true, counts: true, cases: true, legal_holds: true,
});
const ACTION_KEYS = keys<UserPage["actions"][number]>({
  id: true, created_at: true, rule_key: true, penalty_type: true, ends_at: true, strike_expires_at: true,
  appeal_status: true, appeal_decided_at: true, reduced_to_action_id: true, case_id: true, content_removed: true,
  content_kind: true, decided_by_name: true,
});
const HIT_KEYS = keys<UserHit>({ user_id: true, display_name: true, account_status: true, suspended_until: true, matched: true });
const AUDIT_KEYS = keys<AuditRow>({
  id: true, at: true, actor_id: true, actor_role: true, action: true, target_kind: true, target_id: true,
  detail: true, reason: true, actor_name: true,
});

describe("cases through the wrapper", () => {
  it("list -> take -> get -> note -> decide ladder (the server's proposal when penalty is omitted)", async () => {
    const u = await user("Ladder Subject");
    await strikes(u, 1); // proposal: suspension_24h
    const p = await post(u, "rude words");
    await raw(
      `insert into public.media_items (post_id, uploader_id, storage_path, classification, classified_at,
                                       sex_level, violence_level, religion_level, addictions_level)
       values ($1, $2, 'u/secret.jpg', 'contains_women', now(), 1, 0, 0, 0)`,
      [p, u]
    );
    const c = await report("post", p);

    const row = (await admin.list()).find((r) => r.id === c);
    expect(sorted(row)).toEqual(CASE_ROW_KEYS);
    expect(row).toMatchObject({ subject_name: "Ladder Subject", excerpt: "rude words", audience: "public", media_count: 1, taken: false });

    const until = await admin.take(c);
    expect(Date.parse(until)).toBeGreaterThan(Date.now());
    await admin.note(c, "context");

    const view = await admin.get(c);
    expect(sorted(view)).toEqual(CASE_KEYS);
    expect(sorted(view.subject)).toEqual(SUBJECT_KEYS);
    expect(sorted(view.content)).toEqual(CONTENT_KEYS);
    expect(view.media.map(sorted)).toEqual([CHIP_KEYS]);
    expect(view).toMatchObject({
      taken_by_me: true,
      text: "rude words",
      subject: { display_name: "Ladder Subject", active_strikes: 1, ladder_proposal: "suspension_24h" },
      content: { kind: "post", context: { audience: "public", group_name: null, post_author_name: null } },
      media: [{ levels: { sex: 1, violence: 0, religion: 0, addictions: 0 }, removed: false }],
      reporter: { hidden: true },
      ladder: [...DEFAULT_LADDER],
      notes: [{ by_name: "admin", text: "context" }],
    });
    expect(Date.parse(view.taken_until!)).toBe(Date.parse(until));
    expect(JSON.stringify(view)).not.toMatch(/secret\.jpg|storage_path|reporter_id/);

    expect(await admin.decide(c, { type: "ladder", rule_key: "harassment" })).toMatchObject({ resolution: "penalized" });
    expect(await penalty(c)).toBe("suspension_24h");
  });

  it("dismiss resolves the case with no action", async () => {
    const c = await report("post", await post(await user("dismissed")));
    await admin.take(c);
    expect(await admin.decide(c, { type: "dismiss" })).toMatchObject({ resolution: "dismissed" });
    expect(await penalty(c)).toBeUndefined();
  });

  it("messageContext: 5 earlier by default, 15 with a reason; revealReporter with a reason", async () => {
    const u = await user("sender");
    const conv = randomUUID();
    await raw(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3)`, [conv, u, reporter]);
    let last = "";
    for (let i = 0; i <= 20; i++) {
      [{ id: last }] = (await raw<{ id: string }>(
        `insert into public.messages (conversation_id, sender_id, text, created_at)
         values ($1, $2, $3, now() - make_interval(mins => 100 - $4::int)) returning id`,
        [conv, i % 2 ? reporter : u, `m${i}`, i]
      )) as [{ id: string }];
    }
    const c = await report("message", last);

    const five = await admin.messageContext(c, 5);
    expect(five.messages).toHaveLength(6);
    expect(five.has_more).toBe(true);
    expect(five.messages.map(sorted)).toEqual(Array(6).fill(MESSAGE_KEYS));
    expect(five.messages[5]).toMatchObject({ reported: true, text: "m20", from: "subject" });
    expect((await admin.messageContext(c, 15, "pattern check")).messages).toHaveLength(16);

    expect(await admin.revealReporter(c, "false report check")).toEqual({ reporter_id: reporter, display_name: "reporter" });
  });

  it("decideAppeal: a ban appeal needs a senior; the senior overturns", async () => {
    const u = await user("Banned User");
    await strikes(u, 3); // proposal: permanent_ban
    const c = await report("post", await post(u));
    await admin.take(c);
    await admin.decide(c, { type: "ladder", rule_key: "harassment", confirm_name: "Banned User" });
    const [{ id: action }] = (await raw<{ id: string }>(`select id from public.moderation_actions where case_id = $1`, [c])) as [{ id: string }];
    const appealCase = await db.asUser(u, (q) =>
      q.query<{ r: string }>(`select public.appeal_penalty($1, 'please') as r`, [action]).then((r) => r.rows[0]!.r)
    );

    await admin.take(appealCase);
    const view = await admin.get(appealCase);
    expect(sorted(view.appeal)).toEqual(APPEAL_KEYS);
    expect(view.appeal).toMatchObject({ action_id: action, penalty_type: "permanent_ban", requires_senior: true, appeal_status: "pending" });
    await expect(admin.decideAppeal(appealCase, "overturn", null, null)).rejects.toEqual(new AdminError("needs_senior"));
    await admin.release(appealCase);

    await senior.take(appealCase);
    await senior.decideAppeal(appealCase, "overturn", null, "context");
    expect(await raw(`select account_status from public.profiles where id = $1`, [u])).toEqual([{ account_status: "active" }]);
  });
});

it("a pattern case: list row and view carry the numbers; false_report opens a case against the subject", async () => {
  const [u, target] = [await user("Pattern Subject"), await user("Pattern Target")];
  for (let i = 0; i < 10; i++) {
    const c = await report("post", await post(target));
    await raw(`update moderation.conduct_cases set status = 'resolved', resolution = 'dismissed' where id = $1`, [c]);
    await raw(`update public.reports set reporter_id = $1 where id = (select report_id from moderation.conduct_cases where id = $2)`, [u, c]);
  }
  await db.asService((q) => q.query(`select moderation.run_abuse_signals()`));
  const row = (await admin.list()).find((r) => r.kind === "abuse_pattern" && r.subject_user_id === u)!;
  expect(sorted(row.pattern)).toEqual(PATTERN_KEYS);
  expect(row.sla_state).toBe("ok");
  await admin.take(row.id);
  const view = await admin.get(row.id);
  expect(view.pattern_reports!.map(sorted)).toEqual(Array(10).fill(PATTERN_REPORT_KEYS));
  expect(view.pattern_reports![0]).toMatchObject({ target_name: "Pattern Target", outcome: "dismissed", category: "harassment" });
  expect(view.pattern_reports_pending).toBe(0);
  expect(await admin.decide(row.id, { type: "false_report" })).toMatchObject({ resolution: "false_report" });
});

describe("users and audit through the wrapper", () => {
  it("user() and searchUsers() by name and by id", async () => {
    const u = await user("Findable Person");
    await strikes(u, 1);
    const page = await admin.user(u);
    expect(sorted(page)).toEqual(USER_KEYS);
    expect(page.actions.map(sorted)).toEqual([ACTION_KEYS]);
    expect(page).toMatchObject({ id: u, state: "none", ladder_proposal: "suspension_24h", active_strikes: [{ rule_key: "spam" }] });

    const [byName] = await admin.searchUsers("findable person");
    expect(sorted(byName)).toEqual(HIT_KEYS);
    expect(byName).toMatchObject({ user_id: u, matched: "name" });
    expect(await admin.searchUsers(u)).toEqual([expect.objectContaining({ user_id: u, matched: "user_id" })]);
  });

  it("audit() filters by target and by [from, to)", async () => {
    const c = await report("post", await post(await user("audited")));
    await admin.take(c);
    const rows = await admin.audit({ targetId: c, actionPrefix: "case." });
    expect(rows.map(sorted)).toEqual([AUDIT_KEYS]);
    expect(rows[0]).toMatchObject({ action: "case.take", target_id: c, actor_name: "admin" });
    expect(typeof rows[0]!.id).toBe("number");

    const at = Date.parse(rows[0]!.at);
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(await admin.audit({ targetId: c, from: iso(at - 60_000), to: iso(at + 60_000) })).toHaveLength(1);
    expect(await admin.audit({ targetId: c, from: iso(at + 60_000) })).toEqual([]);
    expect(await admin.audit({ targetId: c, to: iso(at - 60_000) })).toEqual([]);
  });
});

describe("admin error mapping (real SQL errors -> AdminErrorCode)", () => {
  const s = { held: "", free: "", done: "", msg: "", lower: "", other: "" };
  beforeAll(async () => {
    const u = await user("errors");
    await strikes(u, 1);
    s.held = await report("post", await post(u));
    await admin.take(s.held);
    s.free = await report("post", await post(u));
    s.done = await report("post", await post(u));
    await admin.take(s.done);
    await admin.decide(s.done, { type: "dismiss" });
    s.other = await report("post", await post(u));
    const conv = randomUUID();
    await raw(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3)`, [conv, u, reporter]);
    const [m] = await raw<{ id: string }>(
      `insert into public.messages (conversation_id, sender_id, text) values ($1, $2, 'hi') returning id`,
      [conv, u]
    );
    s.msg = await report("message", m!.id);
  });

  const offline = supabaseAdminApi(
    { schema: () => ({ rpc: () => Promise.reject(new TypeError("fetch failed")) }) } as unknown as SupabaseClient
  );

  it.each<[string, () => Promise<unknown>, AdminErrorCode]>([
    ["deciding a case nobody took", () => admin.decide(s.free, { type: "dismiss" }), "needs_take"],
    ["a note on a case nobody holds", () => admin.note(s.free, "x"), "needs_take"],
    ["releasing a case you do not hold", () => admin.release(s.free), "needs_take"],
    ["taking a case another admin holds", () => senior.take(s.held), "taken_by_other"],
    ["taking a resolved case", () => admin.take(s.done), "resolved"],
    ["more than 5 earlier messages without a reason", () => admin.messageContext(s.msg, 15), "needs_reason"],
    ["revealing the reporter without a reason", () => admin.revealReporter(s.held, " "), "needs_reason"],
    ["a ladder step below the proposal without a reason", () => admin.decide(s.held, { type: "ladder", rule_key: "spam", penalty: "warning" }), "needs_reason"],
    ["also_resolve naming a case on another target", () => admin.decide(s.held, { type: "dismiss", also_resolve: [s.other] }), "stale"],
    ["a reviewer listing cases", () => api(STAFF.reviewer).list(), "forbidden"],
    ["an admin at aal1", () => supabaseAdminApi(pgliteClient(db, STAFF.admin, { aal: "aal1" })).list(), "forbidden"],
    ["a case that does not exist", () => admin.get(randomUUID()), "not_found"],
    ["a transport failure", () => offline.list(), "network"],
  ])("%s -> %s", async (_, call, code) => {
    const error: unknown = await call().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(AdminError);
    expect((error as AdminError).code).toBe(code);
  });
});

describe("dashboards through the wrapper (8b)", () => {
  it("dashOps, dashReviewers, dashClassifier and classificationLog return the shapes the screens read", async () => {
    const u = await user("dash");
    const m = randomUUID();
    await raw(`insert into public.media_items (id, post_id, uploader_id, storage_path) values ($1, $2, $3, 'media/x')`, [m, await post(u), u]);
    await raw(
      `select moderation.complete_classification_job($1, 'general', 'anthropic', 'claude-haiku-5-5', 'levels', 0.9, 0,
         '{"sex":0,"violence":0,"religion":0,"addictions":0}')`,
      [m]
    );

    const ops = await admin.dashOps();
    expect(Object.keys(ops.lanes).sort()).toEqual(["appeals", "images", "standard", "urgent"]);
    expect([ops.days.length, typeof ops.cost.calls]).toEqual([30, "number"]);
    expect((await admin.dashReviewers(30)).rows.map((r) => r.name)).toEqual(expect.arrayContaining(["reviewer", "reviewer2"]));
    expect(await admin.dashClassifier(1)).toMatchObject({ total: 1, escalated: 0, groups: { sex: { n: 1, l0: 1 } } });
    const [row] = await admin.classificationLog(null, 5);
    expect(row).toMatchObject({ media_item_id: m, model_id: "claude-haiku-5-5", verdict: "levels", confidence: 0.9, outcome: "general" });
    expect(await admin.classificationLog(row)).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>, AdminErrorCode]>([
    ["a reviewer opening the dashboard", () => api(STAFF.reviewer).dashOps(), "forbidden"],
    ["a range the screens never send", () => admin.dashReviewers(14 as 7), "invalid"],
  ])("%s -> %s", async (_, call, code) => {
    await expect(call()).rejects.toMatchObject({ code });
  });
});

// 8b settings and staff (migration 20261201100200): the wrapper's RPC and
// argument names, the shapes the screens read, and the codes they branch on.
describe("settings and staff wrapper", () => {
  const settings = (who: string) => supabaseSettingsApi(pgliteClient(db, who, {}), "https://pipeline.invalid");

  it("reads and writes settings, pauses and staff with the shapes the screens read", async () => {
    const snap: ConfigSnapshot = await settings(STAFF.admin).config();
    expect(snap).toMatchObject({ can_edit: false, values: { batch_size: 20 } });
    await settings(STAFF.senior).setConfig("batch_size", 25, "load");
    expect((await settings(STAFF.senior).config()).changes.batch_size!.by_name).toBe("senior");

    const start = new Date(Date.now() + 86_400_000).toISOString();
    const end = new Date(Date.now() + 2 * 86_400_000).toISOString();
    await settings(STAFF.senior).addPause(start, end, "שבת", "calendar");
    const pauses: SlaPause[] = await settings(STAFF.admin).pauses();
    const pause = pauses.find((p) => p.label === "שבת")!;
    expect(Object.keys(pause).sort()).toEqual(["ends_at", "id", "label", "starts_at"]);
    await settings(STAFF.senior).removePause(pause.id, "wrong");

    const team: StaffMember[] = await settings(STAFF.senior).staff();
    expect(Object.keys(team[0]!).sort()).toEqual(
      ["active", "created_at", "deactivated_at", "display_name", "email", "is_me", "last_sign_in_at", "mfa", "role", "user_id"]
    );
    await settings(STAFF.senior).setRole(STAFF.reviewer2, "admin", "promote");
    await settings(STAFF.senior).setRole(STAFF.reviewer2, "reviewer", "undo");
    await settings(STAFF.senior).deactivate(STAFF.reviewer2, "left");
    await settings(STAFF.senior).reactivate(STAFF.reviewer2, "back");
    expect((await settings(STAFF.admin).staff()).find((m) => m.user_id === STAFF.senior)!.email).toBe("senior@…");
  });

  it.each<[string, () => Promise<unknown>, SettingsErrorCode]>([
    ["an admin editing a setting", () => settings(STAFF.admin).setConfig("batch_size", 30, "x"), "forbidden"],
    ["the locked region blur", () => settings(STAFF.senior).setConfig("region_blur_enabled", true, "x"), "locked"],
    ["a value out of range", () => settings(STAFF.senior).setConfig("batch_size", 999, "x"), "invalid"],
    ["no reason", () => settings(STAFF.senior).setConfig("batch_size", 30, " "), "needs_reason"],
    ["a reviewer listing staff", () => settings(STAFF.reviewer).staff(), "forbidden"],
    ["reactivating an active member", () => settings(STAFF.senior).reactivate(STAFF.admin, "x"), "already_active"],
    ["deactivating without a reason", () => settings(STAFF.senior).deactivate(STAFF.admin, " "), "needs_reason"],
    ["demoting yourself", () => settings(STAFF.senior).setRole(STAFF.senior, "admin", "x"), "self"],
    ["an unknown member", () => settings(STAFF.senior).deactivate(randomUUID(), "x"), "not_found"],
  ])("%s -> %s", async (_, call, code) => {
    const error: unknown = await call().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(SettingsError);
    expect((error as SettingsError).code).toBe(code);
  });
});
