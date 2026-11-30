/**
 * Console settings and staff management (migration 20261201100200; Phase 8
 * plan §3.2, §4.2 8b, fork 24): admins read settings, senior admins edit with a
 * reason and an audit row; locked keys refused; nobody changes their own staff
 * account; the last active senior admin stays.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staffListView } from "@safeplace/visibility-policy";
import { createTestDb, type TestDb } from "../harness";
import { seedFixtures } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: TestDb;
const raw = <T = J>(sql: string, p: unknown[] = []) => db.raw.query<T>(sql, p).then((r) => r.rows);
const call = <T = J>(staff: string, expr: string, p: unknown[] = [], aal: "aal1" | "aal2" = "aal2") =>
  db.asStaff(staff, (q) => q.query<{ r: T }>(`select console.${expr} as r`, p), { aal }).then((r) => r.rows[0]!.r);
const set = (staff: string, key: string, value: unknown, reason: string | null = "tuning") =>
  call(staff, "config_set($1, $2::jsonb, $3)", [key, JSON.stringify(value), reason]);
const lastAudit = (action: string) =>
  raw(`select * from moderation.audit_log where action = $1 order by id desc limit 1`, [action]).then((r) => r[0]);

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
  // Two of the abuse track's keys (migration 20261201100000), when this branch lacks it.
  // The constraints of 20261201100200 hold for direct writes too (below).
  await raw(`alter table moderation.moderation_config
    add column if not exists abuse_dismissed_ratio_min numeric not null default 0.80
      check (abuse_dismissed_ratio_min >= 0 and abuse_dismissed_ratio_min <= 1),
    add column if not exists abuse_message_requests_min integer check (abuse_message_requests_min > 0)`);
});
afterAll(async () => {
  await db.close();
});

describe("settings", () => {
  it("admins read, reviewers and aal1 are refused, only seniors edit", async () => {
    const cfg = await call(STAFF.admin, "config_get()");
    expect(cfg.values).toMatchObject({ high_min: 0.8, ai_answer_mode: "blind_then_feedback", sla_urgent_minutes: 60 });
    expect(cfg.values).not.toHaveProperty("id");
    expect(cfg.editable).toContain("abuse_decided_min");
    expect(cfg.editable).not.toContain("region_blur_enabled");
    expect(cfg.can_edit).toBe(false);
    expect((await call(STAFF.senior, "config_get()")).can_edit).toBe(true);
    await expect(call(STAFF.reviewer, "config_get()")).rejects.toThrow(/staff access denied/);
    await expect(call(STAFF.senior, "config_get()", [], "aal1")).rejects.toThrow(/staff access denied/);
    await expect(set(STAFF.admin, "high_min", 0.75)).rejects.toThrow(/staff access denied/);
  });

  it("a senior change is stored, audited old → new with the reason, and shown as the latest change", async () => {
    expect(await set(STAFF.senior, "high_min", 0.75, "the AI is right above 0.75")).toEqual({ key: "high_min", old: 0.8, new: 0.75 });
    const row = await lastAudit("settings.update");
    expect(row).toMatchObject({
      actor_id: STAFF.senior,
      target_kind: "setting",
      target_id: "high_min",
      reason: "the AI is right above 0.75",
      detail: { key: "pipeline_config.high_min", old: 0.8, new: 0.75 },
    });
    const cfg = await call(STAFF.admin, "config_get()");
    expect(cfg.values.high_min).toBe(0.75);
    expect(cfg.changes.high_min.by_name).toBe("senior");
    await set(STAFF.senior, "ai_answer_mode", "blind");
    await set(STAFF.senior, "ladder", ["warning", "suspension_7d"]);
    await set(STAFF.senior, "escalation_model_id", "claude-sonnet-5-5");
    await set(STAFF.senior, "escalation_model_id", null);
    await set(STAFF.senior, "price_per_1k", { "claude-haiku-5-5": 1.2, "claude-sonnet-5-5": 0 });
    // The abuse track's keys are on the allow-list and validated by their own checks.
    await set(STAFF.senior, "abuse_message_requests_min", 3);
    await set(STAFF.senior, "abuse_message_requests_min", null);
    await expect(set(STAFF.senior, "abuse_dismissed_ratio_min", 1.5)).rejects.toThrow(/invalid value/);
    expect((await raw(`select ai_answer_mode, ladder from moderation.moderation_config`))[0]).toEqual({
      ai_answer_mode: "blind",
      ladder: ["warning", "suspension_7d"],
    });
  });

  it.each([
    ["a locked key (region blur)", "region_blur_enabled", true, "tuning", /locked/],
    ["an unknown key", "no_such_key", 1, "tuning", /unknown setting/],
    ["the wrong JSON type", "claim_minutes", "15", "tuning", /invalid value/],
    ["a fraction for an integer", "claim_minutes", 1.5, "tuning", /invalid value/],
    ["an inverted band (check constraint)", "low_max", 0.9, "tuning", /invalid value/],
    ["a mode outside the enum", "ai_answer_mode", "always", "tuning", /invalid value/],
    ["null for a required key", "batch_size", null, "tuning", /invalid value/],
    ["a blank model id", "model_id", "  ", "tuning", /invalid value/],
    ["no reason", "claim_minutes", 15, "  ", /needs a reason/],
    ["no change", "claim_minutes", 10, "tuning", /unchanged/],
    ["a price list that is not an object", "price_per_1k", [1], "tuning", /invalid value/],
    // Security review 2026-11-30: every value a senior can save stays inside safe limits.
    ["a key off the allow-list", "updated_at", "2026-01-01", "tuning", /unknown setting/],
    ["a key that is SQL", 'low_max" = 0; --', 0, "tuning", /unknown setting/],
    ["a nested ladder", "ladder", [["warning", "suspension_24h"]], "tuning", /invalid value/],
    ["a ladder with a null step", "ladder", ["warning", null], "tuning", /invalid value/],
    ["a ladder that steps down", "ladder", ["permanent_ban", "warning"], "tuning", /invalid value/],
    ["a ladder of 7 steps", "ladder", Array(7).fill("warning"), "tuning", /invalid value/],
    ["audit retention below 730 days", "audit_retention_days", 729, "tuning", /invalid value/],
    ["a removed-media hold below 90 days", "removed_media_hold_days", 89, "tuning", /invalid value/],
    ["a claim lock over 4 hours", "claim_minutes", 241, "tuning", /invalid value/],
    ["a case lock over 4 hours", "case_lock_minutes", 241, "tuning", /invalid value/],
    ["an SLA over 7 days", "sla_appeals_minutes", 10081, "tuning", /invalid value/],
    ["a 200k-character model id", "model_id", "x".repeat(200_000), "tuning", /invalid value/],
    ["a copy: model id", "model_id", "copy:abc", "tuning", /invalid value/],
    ["an uppercase model id", "escalation_model_id", "Claude", "tuning", /invalid value/],
    ["a copy: key in the price list", "price_per_1k", { "copy:m": 1 }, "tuning", /invalid value/],
    ["a negative price", "price_per_1k", { m: -1 }, "tuning", /invalid value/],
    ["a price that is not a number", "price_per_1k", { m: "1" }, "tuning", /invalid value/],
    ["a blank model id in the price list", "price_per_1k", { " ": 1 }, "tuning", /invalid value/],
    ["an abuse window over a year (the nightly interval overflowed)", "abuse_window_days", 2_000_000_000, "tuning", /invalid value/],
    ["a decided minimum above the filed minimum", "abuse_decided_min", 11, "tuning", /invalid value/],
  ])("refuses %s", async (_, key, value, reason, error) => {
    await expect(set(STAFF.senior, key, value, reason)).rejects.toThrow(error);
  });

  it("the same limits hold for a direct service-role write, so a ladder proposal can never be NULL", async () => {
    for (const sql of [
      `update moderation.moderation_config set ladder = '{{warning,suspension_24h}}'`,
      `update moderation.moderation_config set audit_retention_days = 1`,
      `update moderation.pipeline_config set model_id = 'copy:x'`,
    ]) {
      await expect(db.asService((q) => q.query(sql))).rejects.toThrow(/check constraint/);
    }
  });

  it("SLA pauses: admins list, seniors add and remove with a reason, both audited", async () => {
    const id = await call<string>(
      STAFF.senior,
      "sla_pause_add(now() + interval '1 day', now() + interval '2 days', 'שבת', 'calendar')"
    );
    await expect(call(STAFF.admin, "sla_pause_add(now(), now() + interval '1 day', null, 'x')")).rejects.toThrow(/staff access denied/);
    await expect(call(STAFF.senior, "sla_pause_add(now() + interval '2 days', now() + interval '1 day', null, 'x')")).rejects.toThrow(/invalid pause/);
    for (const window of ["now(), now() + interval '100 years'", "now() - interval '10 years', now() + interval '1 minute'"]) {
      await expect(call(STAFF.senior, `sla_pause_add(${window}, null, 'x')`)).rejects.toThrow(/invalid pause/);
    }
    const list = await db.asStaff(STAFF.admin, (q) => q.query<J>(`select * from console.sla_pause_list()`)).then((r) => r.rows);
    expect(list.map((p) => p.id)).toContain(id);
    await call(STAFF.senior, "sla_pause_remove($1, 'wrong date')", [id]);
    expect(await lastAudit("settings.sla_pause_remove")).toMatchObject({ target_id: id, reason: "wrong date" });
    expect(await raw(`select 1 from moderation.sla_pauses where id = $1`, [id])).toHaveLength(0);
  });
});

describe("staff management", () => {
  it("lists staff (email, 2FA, last sign-in): full email for senior admins, masked for admins, none for reviewers", async () => {
    await raw(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified'), ($2, 'unverified')`, [STAFF.admin, STAFF.reviewer]);
    const rows = await db.asStaff(STAFF.senior, (q) => q.query<J>(`select * from console.staff_list()`)).then((r) => r.rows);
    expect(rows[0]).toMatchObject({ user_id: STAFF.senior, role: "senior_admin", is_me: true });
    expect(rows.find((r) => r.user_id === STAFF.admin)).toMatchObject({ email: "admin@staff.test", mfa: true, active: true });
    expect(rows.find((r) => r.user_id === STAFF.reviewer)!.mfa).toBe(false);
    const asAdmin = await db.asStaff(STAFF.admin, (q) => q.query<J>(`select * from console.staff_list()`)).then((r) => r.rows);
    expect(asAdmin.find((r) => r.user_id === STAFF.senior)!.email).toBe("senior@…");
    // Parity with staffListView: every row, both viewers.
    const emails = new Map((await raw(`select id, email from auth.users`)).map((u) => [u.id, u.email]));
    for (const [viewer, list] of [["senior_admin", rows], ["admin", asAdmin]] as const)
      for (const r of list) expect(r.email).toBe(staffListView(viewer, { email: emails.get(r.user_id) ?? null }).email);
    await expect(db.asStaff(STAFF.reviewer, (q) => q.query(`select * from console.staff_list()`))).rejects.toThrow(/staff access denied/);
  });

  it("refuses changing or deactivating yourself or without a reason; changes another member's role with an audit row", async () => {
    await expect(call(STAFF.senior, "staff_set_role($1, 'admin', 'x')", [STAFF.senior])).rejects.toThrow(/your own/);
    await expect(call(STAFF.senior, "staff_deactivate($1, 'x')", [STAFF.senior])).rejects.toThrow(/your own/);
    await expect(call(STAFF.admin, "staff_set_role($1, 'reviewer', 'x')", [STAFF.reviewer2])).rejects.toThrow(/staff access denied/);
    await expect(call(STAFF.senior, "staff_set_role($1, 'admin', ' ')", [STAFF.reviewer2])).rejects.toThrow(/needs a reason/);
    await expect(call(STAFF.senior, "staff_deactivate($1, null)", [STAFF.reviewer2])).rejects.toThrow(/needs a reason/);
    await call(STAFF.senior, "staff_set_role($1, 'admin', 'promoted')", [STAFF.reviewer2]);
    expect(await lastAudit("staff.role")).toMatchObject({
      target_id: STAFF.reviewer2,
      reason: "promoted",
      detail: { old: "reviewer", new: "admin" },
    });
  });

  it("a demotion frees the member's case takes", async () => {
    const [c] = await raw<{ id: string }>(
      `insert into moderation.conduct_cases (kind, lane, status, taken_by, taken_until)
       values ('report', 'standard', 'in_review', $1, now() + interval '30 minutes') returning id`,
      [STAFF.reviewer2]
    );
    await call(STAFF.senior, "staff_set_role($1, 'reviewer', 'back to review')", [STAFF.reviewer2]);
    expect((await raw(`select taken_by, status from moderation.conduct_cases where id = $1`, [c!.id]))[0]).toEqual({
      taken_by: null,
      status: "pending",
    });
  });

  it("never removes the last active senior admin", async () => {
    await expect(raw(`select staff.assert_senior_remains($1)`, [STAFF.senior])).rejects.toThrow(/last active senior/);
    await raw(`update staff.members set role = 'senior_admin' where user_id = $1`, [STAFF.reviewer2]);
    await expect(raw(`select staff.assert_senior_remains($1)`, [STAFF.senior])).resolves.toBeDefined();
    await raw(`update staff.members set role = 'admin' where user_id = $1`, [STAFF.reviewer2]);
  });

  it("deactivation is instant and frees the member's claims; reactivation restores access", async () => {
    const [task] = await raw<{ id: string }>(
      `insert into moderation.review_queue (reason, status, claimed_by, claimed_until)
       values ('classification_failed', 'in_review', $1, now() + interval '10 minutes') returning id`,
      [STAFF.reviewer2]
    );
    await call(STAFF.senior, "staff_deactivate($1, 'left')", [STAFF.reviewer2]);
    expect((await raw(`select claimed_by, status from moderation.review_queue where id = $1`, [task!.id]))[0]).toEqual({
      claimed_by: null,
      status: "pending",
    });
    await expect(call(STAFF.reviewer2, "config_get()")).rejects.toThrow(/staff access denied/);
    await expect(call(STAFF.senior, "staff_deactivate($1, 'x')", [STAFF.reviewer2])).rejects.toThrow(/already deactivated/);
    expect(await lastAudit("staff.deactivate")).toMatchObject({ target_id: STAFF.reviewer2, reason: "left" });

    await expect(call(STAFF.admin, "staff_reactivate($1, 'back')", [STAFF.reviewer2])).rejects.toThrow(/staff access denied/);
    await expect(call(STAFF.senior, "staff_reactivate($1, '')", [STAFF.reviewer2])).rejects.toThrow(/needs a reason/);
    await call(STAFF.senior, "staff_reactivate($1, 'back')", [STAFF.reviewer2]);
    expect(await lastAudit("staff.reactivate")).toMatchObject({ target_id: STAFF.reviewer2, reason: "back" });
    expect((await call(STAFF.reviewer2, "config_get()")).can_edit).toBe(false);
    await expect(call(STAFF.senior, "staff_reactivate($1, 'again')", [STAFF.reviewer2])).rejects.toThrow(/already active/);
  });

  it("staff_invite_member: service role only, re-checks the inviter, records invited_by and audits", async () => {
    const id = "00000000-0000-0000-0000-0000000005c0";
    await raw(`insert into auth.users (id, email, raw_app_meta_data) values ($1, 'new@staff.test', '{"staff":true}')`, [id]);
    const invite = (inviter: string, target = id, confirmed = false, onboarded = false) =>
      db
        .asService((q) =>
          q.query<{ r: J }>(`select moderation.staff_invite_member($1, $2, 'reviewer', 'Nechama', $3, $4) as r`, [inviter, target, confirmed, onboarded])
        )
        .then((r) => r.rows[0]!.r);
    await expect(
      db.asStaff(STAFF.senior, (q) => q.query(`select moderation.staff_invite_member($1, $1, 'reviewer', 'x', false, false)`, [STAFF.senior]))
    ).rejects.toThrow(/permission denied/);
    await expect(invite(STAFF.admin)).rejects.toThrow(/staff access denied/);
    expect(await invite(STAFF.senior)).toEqual({ role: "reviewer", active: true, existing: false, link: "invite" });
    expect((await raw(`select invited_by from staff.members where user_id = $1`, [id]))[0]!.invited_by).toBe(STAFF.senior);
    // The link kind follows the auth state and is in the audit row.
    expect((await invite(STAFF.senior, id, true)).link).toBe("recovery");
    expect(await lastAudit("staff.invite")).toMatchObject({ actor_id: STAFF.senior, target_id: id, detail: { existing: true, link: "recovery" } });
    expect((await invite(STAFF.senior, id, true, true)).link).toBe("none");
    // An existing senior admin is never re-linked from the console (security review 2026-11-30).
    const second = "00000000-0000-0000-0000-0000000005c1";
    await raw(`insert into auth.users (id, email, raw_app_meta_data) values ($1, 'senior2@staff.test', '{"staff":true}')`, [second]);
    await raw(`insert into staff.members (user_id, display_name, role) values ($1, 'senior2', 'senior_admin')`, [second]);
    await expect(invite(STAFF.senior, second, true)).rejects.toThrow(/existing senior admin/);
  });
});
