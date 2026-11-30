/**
 * The admin area's data access (plan §4.2, Task 8 `console.*` RPCs in
 * supabase/migrations/20261122100500_console_admin_api.sql). Screens talk to
 * `AdminApi` only, as the review area does with `ReviewApi`. Every RPC
 * re-checks role, aal2 and the take in SQL. Admins never see media: it comes
 * as chips {id, levels | null, removed}, never a path (fork 2).
 */
import type { SupabaseClient } from "@safeplace/api-client";
import type { ContentGroup, ContentLevels, PenaltyType, ReviewReason } from "@safeplace/visibility-policy";
import { dashRpcs, type DashApi } from "./dash";

export type CaseKind = "report" | "prohibited_media" | "abuse_pattern" | "penalty_appeal";
export type CaseLane = "urgent" | "images" | "standard" | "appeals";
export type CaseStatus = "pending" | "in_review" | "resolved";
export type TargetKind = "post" | "comment" | "message" | "user" | "profile_photo";
export type LadderStep = Exclude<PenaltyType, "content_removed">;
export type AppealStatus = "none" | "pending" | "upheld" | "overturned";

/**
 * The ladder's default steps (moderation_config.ladder). shortcut: the 8a API
 * has no config read, so the dialog draws this default; the proposal itself
 * always comes from the server. Read the setting once 8b's settings API lands.
 */
export const DEFAULT_LADDER: readonly LadderStep[] = ["warning", "suspension_24h", "suspension_7d", "permanent_ban"];

/** Rules with a direct track (plan §3.4) and the penalties each allows (mirror of case_decide). */
export const DIRECT_PENALTIES = {
  severe_harassment: ["suspension_7d", "permanent_ban"],
  physical_threat: ["permanent_ban"],
  minors_risk: ["permanent_ban"],
  dangerous_misinformation: ["warning", "suspension_24h", "suspension_7d"],
} as const satisfies Record<string, readonly LadderStep[]>;
export type DirectRule = keyof typeof DIRECT_PENALTIES;
export const LADDER_RULES = [
  "harassment",
  "spam",
  "misinformation",
  "false_reporting",
  "classifier_evasion",
  "prohibited_media",
  "other_inappropriate",
] as const;
export type LadderRule = (typeof LADDER_RULES)[number];
export type RuleKey = LadderRule | DirectRule;

/** `cases_list`: no media in the list; text only as an 80-character excerpt. */
export interface CaseRow {
  id: string;
  kind: CaseKind;
  lane: CaseLane;
  status: CaseStatus;
  created_at: string;
  sla_due_at: string;
  resolved_at: string | null;
  resolution: string | null;
  subject_user_id: string | null;
  subject_name: string | null;
  target_kind: TargetKind | null;
  report_category: string | null;
  rule_key: string | null;
  appeal_penalty: PenaltyType | null;
  media_count: number;
  taken: boolean;
  taken_by_me: boolean;
  taken_until: string | null;
  excerpt: string | null;
  /** The post's (or the comment's post's) first audience. */
  audience: Audience | null;
  /** Other open reports on the same target. */
  sibling_count: number;
  taken_by_name: string | null;
  prohibited_group: ProhibitedGroup | null;
  /** abuse_pattern rows only. */
  pattern: AbusePattern | null;
  /** The server's SLA state (stored pauses, sla_at_risk_ratio); null once resolved. */
  sla_state: "ok" | "risk" | "late" | null;
}

export type Audience = "public" | "followers_only" | "group" | "family_space";
export type ProhibitedGroup = Exclude<ContentGroup, "addictions">;

export interface MediaChip {
  id: string;
  levels: ContentLevels | null;
  removed: boolean;
}

/** `case_get`: adminCaseView plus what the case screens need. */
export interface AdminCase {
  id: string;
  kind: CaseKind;
  lane: CaseLane;
  status: CaseStatus;
  created_at: string;
  sla_due_at: string;
  resolved_at: string | null;
  resolution: string | null;
  taken: boolean;
  taken_by_me: boolean;
  taken_until: string | null;
  subject_user_id: string | null;
  subject: {
    display_name: string;
    account_status: string;
    suspended_until: string | null;
    active_strikes: number;
    ladder_proposal: LadderStep;
    actions_total: number;
    open_cases: number;
    created_at: string;
    next_strike_expiry: string | null;
    /** Earlier decisions, newest first (not this case's, not the appealed one); at most 3. */
    last_decisions: { rule_key: string | null; penalty_type: PenaltyType; created_at: string }[];
    reports_90d: { filed: number; filed_dismissed_ratio: number; received: number; received_upheld: number };
  } | null;
  target_kind: TargetKind | null;
  /**
   * `deleted`: the row is gone and this is the snapshot taken at creation (id null).
   * `deleted_by_owner`: the owner deleted it, the row is kept under a legal hold.
   */
  content: {
    kind: TargetKind;
    id: string | null;
    created_at: string;
    removed: boolean;
    deleted: boolean;
    deleted_by_owner: boolean;
    /** Where a post or comment lives; a family space is never named. */
    context: { audience: Audience | null; group_name: string | null; post_author_name: string | null } | null;
  } | null;
  text: string | null;
  media: MediaChip[];
  media_waiting: number;
  report: { category: string; note: string | null } | null;
  /** Reliability numbers only; the identity is behind `revealReporter` (§10 q9). */
  reporter: { hidden: true; reports_last_30d: number; dismissed_ratio: number } | null;
  prohibited: {
    group: ProhibitedGroup;
    decided_at: string;
    reviewer_name: string | null;
    /** The task reason the verdict came from. */
    source: ReviewReason | null;
    /** SHA-256-identical copies the verdict also removed (fork 19). */
    copies: number;
  } | null;
  appeal: {
    action_id: string;
    penalty_type: PenaltyType;
    rule_key: string | null;
    decided_at: string;
    ends_at: string | null;
    strike_expires_at: string | null;
    appeal_status: AppealStatus;
    note: string | null;
    content_ref: { kind: TargetKind; created_at: string; excerpt: string | null; media: boolean; removed: boolean } | null;
    origin_case_id: string | null;
    requires_senior: boolean;
    decided_by_name: string | null;
  } | null;
  /**
   * Abuse-pattern numbers, or the restored-media flag: `media_restored` marks a
   * penalty whose image a classification appeal restored; `system` marks a
   * case the system opened for it (no user appeal text).
   */
  pattern: ({ system?: boolean; media_restored?: boolean } & Record<string, unknown>) | null;
  sibling_reports: { id: string; category: string; created_at: string }[];
  /** abuse_pattern only: the subject's last 10 decided reports filed, newest first. */
  pattern_reports: PatternReport[] | null;
  /** abuse_pattern only: undecided reports in the window, a count (their cases are in the list). */
  pattern_reports_pending: number | null;
  /** abuse_pattern only: the subject's open false-reporting cases and active false_reporting strikes. */
  pattern_false_reporting: { open_cases: number; active_strikes: number } | null;
  /** moderation_config.ladder; DEFAULT_LADDER only when absent. */
  ladder: LadderStep[] | null;
  notes: { by_name: string | null; at: string; text: string }[];
}

/**
 * An abuse_pattern case's numbers (moderation.user_abuse_signals) and the
 * thresholds they crossed (fork 21). Numbers only, never a list of people.
 * A type (not an interface) so it fits AdminCase.pattern's record.
 */
export type AbusePattern = {
  reports_filed: number;
  reports_dismissed: number;
  reports_upheld: number;
  /** Dismissed / decided; null while none is decided. */
  dismissed_ratio: number | null;
  users_reported: number;
  top_user_reports: number;
  message_requests_sent: number;
  window_days: number;
  since: string;
  thresholds: {
    reports_filed_min: number;
    decided_min: number;
    dismissed_ratio_min: number;
    message_requests_min: number | null;
  };
};
export type ReportOutcome = "pending" | "dismissed" | "dismissed_no_women" | "false_report" | "upheld" | "upheld_removed" | "unknown";
export interface PatternReport {
  /** Jerusalem calendar date, "2026-11-14": never a time, which would match the report's case. */
  day: string;
  category: string;
  /** The reported user; null for a message (the other party of a private conversation) or when they are gone. */
  target_name: string | null;
  outcome: ReportOutcome;
}

export interface TranscriptMessage {
  /** Null for the other party (an id would identify them) and for the snapshot. */
  id: string | null;
  from: "subject" | "other";
  created_at: string;
  text: string | null;
  reported: boolean;
  /** The row is gone; the text is the case snapshot. */
  deleted: boolean;
  removed: boolean;
  deleted_for_everyone: boolean;
  deleted_by_owner: boolean;
  media: MediaChip[];
}
export interface MessageContext {
  messages: TranscriptMessage[];
  has_more: boolean;
}

/** `case_decide` input (plan §3.4). */
export type CaseDecision =
  | { type: "dismiss" | "false_report"; also_resolve?: string[] }
  | { type: "remove_content"; rule_key: RuleKey; also_resolve?: string[] }
  | {
      type: "ladder";
      rule_key: LadderRule;
      /** Omitted: the server applies its own proposal. Set only when going lower. */
      penalty?: LadderStep;
      reason?: string;
      confirm_name?: string;
      remove_content?: boolean;
      also_resolve?: string[];
    }
  | {
      type: "direct";
      rule_key: DirectRule;
      penalty: LadderStep;
      remove_content?: boolean;
      counts_as_strike?: boolean;
      /** Every permanent ban needs the display name typed exactly. */
      confirm_name?: string;
      authority?: { agency: string; reported_on: string; reference: string; note?: string };
      also_resolve?: string[];
    }
  | { type: "send_media"; urgent?: boolean };

export type AppealOutcome = "uphold" | "reduce" | "overturn";

export interface UserPage {
  id: string;
  display_name: string;
  account_status: string;
  created_at: string;
  state: "none" | "suspended" | "banned";
  suspended_until: string | null;
  active_strikes: { action_id: string; rule_key: string | null; expires_at: string }[];
  ladder_proposal: LadderStep;
  actions: {
    id: string;
    created_at: string;
    rule_key: string | null;
    penalty_type: PenaltyType;
    ends_at: string | null;
    strike_expires_at: string | null;
    appeal_status: AppealStatus;
    appeal_decided_at: string | null;
    reduced_to_action_id: string | null;
    case_id: string | null;
    content_removed: boolean;
    content_kind: TargetKind | null;
    decided_by_name: string | null;
  }[];
  counts: {
    reports_filed: number;
    reports_filed_90d: number;
    reports_dismissed_ratio: number | null;
    reports_received: number;
  };
  cases: { id: string; kind: CaseKind; lane: CaseLane; status: CaseStatus; created_at: string; resolution: string | null }[];
  legal_holds: { id: string; reason: string; set_at: string }[];
}

export interface UserHit {
  user_id: string;
  display_name: string;
  account_status: string;
  suspended_until: string | null;
  matched: "name" | "user_id" | "post" | "comment" | "message";
}

export interface AuditRow {
  id: number;
  at: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  target_kind: string | null;
  target_id: string | null;
  detail: Record<string, unknown> | null;
  reason: string | null;
  actor_name: string | null;
}

export interface AuditFilter {
  actionPrefix?: string | null;
  targetId?: string | null;
  beforeId?: number | null;
  limit?: number;
  /** [from, to) as ISO instants. */
  from?: string | null;
  to?: string | null;
}

export type AdminErrorCode =
  | "forbidden"
  | "needs_take"
  | "needs_senior"
  | "needs_reason"
  | "invalid"
  | "taken_by_other"
  | "resolved"
  | "not_found"
  | "stale"
  | "network";

export class AdminError extends Error {
  constructor(readonly code: AdminErrorCode) {
    super(code);
  }
}

/** The dashboards (8b) are part of the admin API: same RPC path, same errors. */
export interface AdminApi extends DashApi {
  list(status?: "open" | "resolved" | "all"): Promise<CaseRow[]>;
  /** Takes (or extends) the 30-minute lock. Returns `taken_until`. */
  take(caseId: string): Promise<string>;
  release(caseId: string): Promise<void>;
  get(caseId: string): Promise<AdminCase>;
  /**
   * The reported message and `before` earlier ones (5, 15, 25 … 105); past 5
   * needs a reason, and each call goes at most 10 past what this admin opened (fork 25).
   */
  messageContext(caseId: string, before: number, reason?: string): Promise<MessageContext>;
  revealReporter(caseId: string, reason: string): Promise<{ reporter_id: string; display_name: string | null }>;
  decide(caseId: string, decision: CaseDecision): Promise<{ resolution: string | null }>;
  decideAppeal(caseId: string, outcome: AppealOutcome, reducedTo: LadderStep | null, note: string | null): Promise<void>;
  user(userId: string): Promise<UserPage>;
  searchUsers(q: string): Promise<UserHit[]>;
  audit(filter: AuditFilter): Promise<AuditRow[]>;
  /** A note on a case someone holds (1–1000 characters). */
  note(caseId: string, text: string): Promise<void>;
}

/** Postgres error → screen error (Task 8 codes). Anything unknown is treated as a retryable failure. */
export function adminErrorCode(error: { code?: string; message?: string }): AdminErrorCode {
  const msg = error.message ?? "";
  switch (error.code) {
    case "42501":
      if (/senior/i.test(msg)) return "needs_senior";
      return /take the case|no take/i.test(msg) ? "needs_take" : "forbidden";
    case "22023":
      if (/needs a reason/i.test(msg)) return "needs_reason";
      // The case moved under the dialog: siblings changed, or the proposal became a ban.
      return /also_resolve|typed exactly/i.test(msg) ? "stale" : "invalid";
    case "P0002":
    case "23503":
      return "not_found";
    case "55000":
      // "already resolved/decided/appealed"; other wrong-state refusals (nothing to send,
      // subject gone) leave the case open, so they must not read as "resolved".
      return /already/i.test(msg) ? "resolved" : "invalid";
    case "55P03":
      return /sibling/i.test(msg) ? "stale" : "taken_by_other";
    default:
      return "network";
  }
}

export function supabaseAdminApi(supabase: SupabaseClient): AdminApi {
  async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    let res;
    try {
      res = await supabase.schema("console").rpc(fn, args);
    } catch {
      throw new AdminError("network");
    }
    if (res.error) throw new AdminError(adminErrorCode(res.error));
    return res.data as T;
  }

  return {
    list: (status = "open") => rpc("cases_list", { p_status: status, p_limit: 500 }),
    take: async (caseId) => (await rpc<{ taken_until: string }>("case_take", { p_case_id: caseId })).taken_until,
    release: (caseId) => rpc("case_release", { p_case_id: caseId }),
    get: (caseId) => rpc("case_get", { p_case_id: caseId }),
    messageContext: (caseId, before, reason) =>
      rpc("case_message_context", { p_case_id: caseId, p_before_count: before, p_reason: reason ?? null }),
    revealReporter: (caseId, reason) => rpc("case_reveal_reporter", { p_case_id: caseId, p_reason: reason }),
    decide: (caseId, decision) => rpc("case_decide", { p_case_id: caseId, p_decision: decision }),
    decideAppeal: (caseId, outcome, reducedTo, note) =>
      rpc("appeal_decide", { p_case_id: caseId, p_outcome: outcome, p_reduced_to: reducedTo, p_note: note }),
    user: (userId) => rpc("user_get", { p_user_id: userId }),
    searchUsers: (q) => rpc("user_search", { p_q: q }),
    audit: (f) =>
      rpc("audit_list", {
        p_action_prefix: f.actionPrefix ?? null,
        p_target_id: f.targetId ?? null,
        p_before_id: f.beforeId ?? null,
        p_limit: f.limit ?? 50,
        p_from: f.from ?? null,
        p_to: f.to ?? null,
      }),
    note: (caseId, text) => rpc("case_note", { p_case_id: caseId, p_note: text }),
    ...dashRpcs(rpc),
  };
}
