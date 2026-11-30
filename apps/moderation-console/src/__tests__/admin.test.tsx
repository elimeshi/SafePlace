import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adminErrorCode, type AdminCase } from "../api/admin";
import { adminCopy as c } from "../copy/admin";
import { CaseRoute } from "../pages/admin/CasePage";
import { BanConfirm, MinorsDialog, PenaltyDialog, type PenaltyTarget } from "../pages/admin/dialogs";
import { fakeAdmin, fakeApi, renderAt, staff } from "./helpers";

afterEach(cleanup);

it.each([
  ["42501", "take the case first", "needs_take"],
  ["42501", "no take on this case", "needs_take"],
  ["42501", "a permanent-ban appeal needs a senior admin", "needs_senior"],
  ["42501", "staff role required", "forbidden"],
  ["22023", "a step below the proposal needs a reason", "needs_reason"],
  ["22023", "a permanent ban needs the user's display name typed exactly", "stale"],
  ["22023", "penalty is above the ladder proposal", "invalid"],
  ["55P03", "a sibling report is taken by someone else", "stale"],
  ["P0002", "case not found", "not_found"],
  ["55000", "case already resolved", "resolved"],
  ["55000", "no classified media without an open task to send", "invalid"],
  ["55P03", "case is taken by someone else", "taken_by_other"],
  [undefined, "Failed to fetch", "network"],
])("Postgres %s (%s) maps to %s", (code, message, expected) => {
  expect(adminErrorCode({ code, message })).toBe(expected);
});

const target = (over: Partial<PenaltyTarget> = {}): PenaltyTarget => ({
  name: "Dan",
  activeStrikes: 1,
  proposal: "suspension_24h",
  content: null,
  canRemove: false,
  ladder: ["warning", "suspension_24h", "suspension_7d", "permanent_ban"],
  ...over,
});
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("penalty dialog", () => {
  it("applies the proposal; going lower offers only lower steps and needs a reason", () => {
    const onApply = vi.fn();
    render(<PenaltyDialog target={target()} initialRule="harassment" onClose={() => {}} onApply={onApply} />);
    const apply = button(c.penaltyDialog.apply(c.penalties.suspension_24h));
    expect(apply.disabled).toBe(false);

    fireEvent.click(screen.getByLabelText(c.penaltyDialog.lower));
    // Never above the proposal: only the warning is offered.
    expect(screen.queryByRole("radio", { name: c.penalties.suspension_7d })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: c.penalties.warning }));
    const lower = button(c.penaltyDialog.apply(c.penalties.warning));
    expect(lower.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(c.penaltyDialog.reason), { target: { value: "first offense in context" } });
    expect(lower.disabled).toBe(false);
    fireEvent.click(lower);
    expect(onApply).toHaveBeenCalledWith({
      type: "ladder",
      rule_key: "harassment",
      penalty: "warning",
      remove_content: false,
      reason: "first offense in context",
    });
  });

  it("a direct penalty chosen under one rule does not carry over to another", () => {
    const onApply = vi.fn();
    render(<PenaltyDialog target={target()} initialRule="severe_harassment" onClose={() => {}} onApply={onApply} />);
    fireEvent.click(screen.getByRole("radio", { name: c.penalties.permanent_ban }));
    fireEvent.click(screen.getByRole("radio", { name: c.rules.dangerous_misinformation }));
    // Nothing chosen for the new rule yet: no apply, and certainly no ban.
    for (const b of screen.getAllByRole("button", { name: new RegExp(`^${c.penaltyDialog.apply("")}`) })) expect((b as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: c.penalties.warning }));
    fireEvent.click(button(c.penaltyDialog.apply(c.penalties.warning)));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ type: "direct", rule_key: "dangerous_misinformation", penalty: "warning" }));
  });
});

it.each([
  ["Dan Cohen", true],
  ["Dan Coh", false],
  ["Dan Cohen ", false],
  ["dan cohen", false],
])("ban confirm with %j typed is enabled: %s", (typed, enabled) => {
  render(<BanConfirm name="Dan Cohen" ordinal={4} onClose={() => {}} onConfirm={() => {}} />);
  fireEvent.change(screen.getByLabelText(c.ban.field("Dan Cohen")), { target: { value: typed } });
  expect(button(c.ban.confirm).disabled).toBe(!enabled);
});

it("minors form needs agency, reference and a date not in the future", () => {
  const onConfirm = vi.fn();
  render(<MinorsDialog by="me" onClose={() => {}} onConfirm={onConfirm} />);
  const confirm = button(c.minors.confirm);
  fireEvent.change(screen.getByLabelText(c.minors.agency), { target: { value: "Police" } });
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(c.minors.reference), { target: { value: "R-1" } });
  expect(confirm.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText(c.minors.date), { target: { value: "2999-01-01" } });
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(c.minors.date), { target: { value: "2026-01-02" } });
  fireEvent.click(confirm);
  expect(onConfirm).toHaveBeenCalledWith({ agency: "Police", reported_on: "2026-01-02", reference: "R-1" });
});

const adminCase = (over: Partial<AdminCase>): AdminCase => ({
  id: "c1",
  kind: "report",
  lane: "standard",
  status: "in_review",
  created_at: new Date().toISOString(),
  sla_due_at: new Date(Date.now() + 3_600_000).toISOString(),
  resolved_at: null,
  resolution: null,
  taken: true,
  taken_by_me: true,
  taken_until: new Date(Date.now() + 600_000).toISOString(),
  subject_user_id: null,
  subject: null,
  target_kind: null,
  content: null,
  text: null,
  media: [],
  media_waiting: 0,
  report: null,
  reporter: null,
  prohibited: null,
  pattern: null,
  pattern_reports: null,
  pattern_reports_pending: null,
  pattern_false_reporting: null,
  sibling_reports: [],
  ladder: null,
  notes: [],
  appeal: null,
  ...over,
});
const appealCase = (penalty: "permanent_ban" | "suspension_7d"): AdminCase =>
  adminCase({
    kind: "penalty_appeal",
    lane: "appeals",
    appeal: {
    action_id: "a1",
    penalty_type: penalty,
    rule_key: "physical_threat",
    decided_at: new Date().toISOString(),
    ends_at: null,
    strike_expires_at: null,
    appeal_status: "pending",
    note: "please",
    content_ref: null,
    origin_case_id: null,
    requires_senior: penalty === "permanent_ban",
    decided_by_name: null,
    },
  });
const renderCase = (role: "admin" | "senior_admin", admin: ReturnType<typeof fakeAdmin>) =>
  renderAt("/admin/cases/c1", fakeApi(staff(role)), <Routes><Route path="/admin/cases/:id" element={<CaseRoute />} /></Routes>, undefined, admin);

describe("appeal: a permanent ban needs a senior admin", () => {
  it.each([
    ["admin", "permanent_ban", true],
    ["senior_admin", "permanent_ban", false],
    ["admin", "suspension_7d", false],
  ] as const)("%s on %s is locked: %s", async (role, penalty, locked) => {
    renderCase(role, fakeAdmin({ get: async () => appealCase(penalty) }));
    await screen.findByText(c.appeal.userAppeal);
    expect(screen.queryByText(c.appeal.senior) !== null).toBe(locked);
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(c.appeal.uphold) }));
    // Locked: no decision button, only "save a note" (lab: the admin may add a note).
    if (locked) expect(screen.queryByRole("button", { name: c.appeal.save })).toBeNull();
    else await waitFor(() => expect(button(c.appeal.save).disabled).toBe(false));
    expect(screen.queryByRole("button", { name: c.appeal.saveNote }) !== null).toBe(locked);
  });
});

describe("every permanent ban goes through the typed-name confirm", () => {
  const subject = {
    display_name: "Dan Cohen", account_status: "active", suspended_until: null, active_strikes: 0,
    ladder_proposal: "warning", actions_total: 0, open_cases: 1, created_at: new Date().toISOString(),
    next_strike_expiry: null, last_decisions: [], reports_90d: { filed: 0, filed_dismissed_ratio: 0, received: 1, received_upheld: 0 },
  } as const;
  it.each(["physical_threat", "minors_risk"] as const)("%s", async (rule) => {
    const decide = vi.fn(async () => ({ resolution: "penalized" }));
    renderCase("admin", fakeAdmin({ get: async () => adminCase({ subject_user_id: "u1", subject: { ...subject, last_decisions: [] } }), decide }));
    fireEvent.click(await screen.findByRole("button", { name: c.decide.penalty }));
    fireEvent.click(screen.getByRole("radio", { name: c.rules[rule] }));
    fireEvent.click(button(c.penaltyDialog.apply(c.penalties.permanent_ban)));
    fireEvent.change(screen.getByLabelText(c.ban.field("Dan Cohen")), { target: { value: "Dan Cohen" } });
    fireEvent.click(button(c.ban.confirm));
    // Minors risk: the authorities form comes after the name.
    if (rule === "minors_risk") {
      expect(decide).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText(c.minors.agency), { target: { value: "Police" } });
      fireEvent.change(screen.getByLabelText(c.minors.reference), { target: { value: "R-1" } });
      fireEvent.click(button(c.minors.confirm));
    }
    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith(
        "c1",
        expect.objectContaining({ type: "direct", rule_key: rule, penalty: "permanent_ban", confirm_name: "Dan Cohen", ...(rule === "minors_risk" && { authority: expect.objectContaining({ reference: "R-1" }) }) })
      )
    );
  });
});

it("a message case cannot be decided until its transcript loads", async () => {
  const messageContext = vi
    .fn()
    .mockRejectedValueOnce(new Error("down"))
    .mockResolvedValue({ has_more: false, messages: [] });
  const message = adminCase({
    target_kind: "message",
    content: { kind: "message", id: "m1", created_at: new Date().toISOString(), removed: false, deleted: false, deleted_by_owner: false, context: null },
  });
  renderCase("admin", fakeAdmin({ get: async () => message, messageContext }));
  await screen.findByText(c.transcript.failed);
  expect(button(c.decide.dismiss).disabled).toBe(true);
  fireEvent.click(button(c.error.retry));
  await waitFor(() => expect(button(c.decide.dismiss).disabled).toBe(false));
  expect(screen.queryByText(c.transcript.failed)).toBeNull();
});

describe("pattern case decisions", () => {
  const pattern = {
    reports_filed: 12, reports_dismissed: 11, reports_upheld: 1, dismissed_ratio: 0.92, users_reported: 1, top_user_reports: 12,
    message_requests_sent: 0, window_days: 30, since: new Date().toISOString(),
    thresholds: { reports_filed_min: 10, decided_min: 5, dismissed_ratio_min: 0.8, message_requests_min: null },
  };
  const patternCase = (proposal: "warning" | "suspension_24h") =>
    adminCase({
      kind: "abuse_pattern",
      subject_user_id: "u1",
      subject: {
        display_name: "Dan", account_status: "active", suspended_until: null, active_strikes: proposal === "warning" ? 0 : 1,
        ladder_proposal: proposal, actions_total: 0, open_cases: 1, created_at: new Date().toISOString(), next_strike_expiry: null,
        last_decisions: [], reports_90d: { filed: 12, filed_dismissed_ratio: 0.92, received: 0, received_upheld: 0 },
      },
      pattern,
      pattern_reports: [{ day: "2026-11-14", category: "spam", target_name: "Avi", outcome: "dismissed_no_women" }],
      pattern_reports_pending: 2,
      pattern_false_reporting: { open_cases: 0, active_strikes: proposal === "warning" ? 0 : 1 },
    });
  it.each([
    [c.decide.dismiss, { type: "dismiss" }],
    [c.pattern.falseCase, { type: "false_report" }],
  ])("%s sends %j", async (label, payload) => {
    const decide = vi.fn(async () => ({ resolution: "dismissed" }));
    renderCase("admin", fakeAdmin({ get: async () => patternCase("warning"), decide }));
    expect(await screen.findByText(c.pattern.outcomes.dismissed_no_women)).toBeTruthy();
    expect(screen.getByText(c.pattern.pending(2))).toBeTruthy();
    fireEvent.click(button(label));
    await waitFor(() => expect(decide).toHaveBeenCalledWith("c1", payload));
  });

  it.each(["warning", "suspension_24h"] as const)("warn opens the penalty dialog on false_reporting only (proposal %s)", async (proposal) => {
    const decide = vi.fn(async () => ({ resolution: "penalized" }));
    renderCase("admin", fakeAdmin({ get: async () => patternCase(proposal), decide }));
    fireEvent.click(await screen.findByRole("button", { name: c.pattern.warn }));
    expect(decide).not.toHaveBeenCalled();
    expect((screen.getByRole("radio", { name: c.rules.false_reporting }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("radio", { name: c.rules.harassment })).toBeNull();
    expect(screen.queryByRole("radio", { name: c.rules.physical_threat })).toBeNull();
    fireEvent.click(button(c.penaltyDialog.apply(c.penalties[proposal])));
    await waitFor(() => expect(decide).toHaveBeenCalledWith("c1", expect.objectContaining({ type: "ladder", rule_key: "false_reporting" })));
  });
});
