/**
 * The review area's data access (plan §4.2, Task 7 `console.review_*` RPCs).
 * Screens talk to `ReviewApi` only; packages/db-testing console-client-contract.test.ts
 * runs the Supabase implementation below against the real SQL. Every RPC
 * re-checks role, aal2, the claim and two pairs of eyes in SQL.
 */
import type { SupabaseClient } from "@safeplace/api-client";
import type { ContentGroup, ContentLevels, ContextKind, ReviewReason, ReviewerTaskView } from "@safeplace/visibility-policy";

/** The review lanes (plan §3.6); case lanes never reach this area. */
export type ReviewLane = "urgent" | "images";

/** `review_list`: one row per parent content; lane and SLA are the group's most urgent task. */
export interface QueueRow {
  id: string;
  lane: ReviewLane;
  reason: ReviewReason;
  created_at: string;
  sla_due_at: string;
  context_kind: ContextKind;
  media_count: number;
  media_open: number;
  report_category: string | null;
  is_appeal: boolean;
  stuck: boolean;
  skip_count: number;
  claimed: boolean;
  claimed_by_me: boolean;
  claimed_until: string | null;
  /** The server's SLA state (stored pauses, sla_at_risk_ratio). */
  sla_state: "ok" | "risk" | "late";
}

export type SiblingState = "decided" | "mine" | "unavailable" | "claimable";

/** `review_get`: the anonymized view (policy `reviewerTaskView`) plus lane, claim and media. */
export interface ReviewTask extends ReviewerTaskView {
  lane: ReviewLane;
  slaDueAt: string;
  claimedUntil: string | null;
  isAppeal: boolean;
  stuck: boolean;
  media: { id: string; contentType: string }[];
  siblings: { taskId: string | null; mediaId: string; position: number; state: SiblingState }[];
}

export type AiLevels = NonNullable<ReviewerTaskView["aiLevels"]>;
export type ProhibitedGroup = Exclude<ContentGroup, "addictions">;
export type Decision = { levels: ContentLevels } | { prohibited: ProhibitedGroup };

export interface DecideResult {
  decision_id: string;
  /** SHA-256-identical copies the decision also applied to (fork 19). */
  copies: number;
  /** Non-null only in `blind_then_feedback` mode (fork 9). */
  ai_levels: AiLevels | null;
}

export type SkipReason = "need_other_opinion" | "personal_conflict" | "cannot_view";

export interface HistoryRow {
  at: string;
  kind: "decision" | "skip";
  task_id: string;
  reason: ReviewReason;
  context_kind: ContextKind;
  levels: ContentLevels | null;
  prohibited_group: ProhibitedGroup | null;
  skip_reason: SkipReason | null;
  copies: number | null;
  appeal_state: "pending" | "upheld" | "changed" | null;
}

export type ReviewErrorCode =
  | "forbidden"
  | "not_claimed"
  | "claim_expired"
  | "claimed_by_other"
  | "resolved"
  | "not_found"
  | "invalid"
  | "network";

export class ReviewError extends Error {
  constructor(readonly code: ReviewErrorCode) {
    super(code);
  }
}

export interface ReviewApi {
  /** `review_enter`: an admin confirms the media-area warning (fork 1); refresh the session after. */
  enter(): Promise<void>;
  list(lane: ReviewLane | null, includeStuck?: boolean): Promise<QueueRow[]>;
  /** Claims the task and its open claimable siblings; re-calling extends. Returns `claimed_until`. */
  claim(taskId: string): Promise<string>;
  release(taskId: string): Promise<void>;
  get(taskId: string): Promise<ReviewTask>;
  /** A fresh 60 s media URL for the claimed task. Never stored; re-request on expiry. */
  mediaUrl(taskId: string, mediaId: string): Promise<string>;
  logReveal(taskId: string, mediaId: string, kind: "reveal" | "colour"): Promise<void>;
  decide(taskId: string, decision: Decision): Promise<DecideResult>;
  /** Returns whether the task is now stuck (2 skips). */
  skip(taskId: string, reason: SkipReason): Promise<boolean>;
  history(limit: number, before?: string | null): Promise<HistoryRow[]>;
}

/** Postgres error → screen error (Task 7 codes). Anything unknown is treated as a retryable failure. */
export function reviewErrorCode(error: { code?: string; message?: string }): ReviewErrorCode {
  const msg = error.message ?? "";
  switch (error.code) {
    case "42501":
      if (/expired/i.test(msg)) return "claim_expired";
      return /no (active )?claim/i.test(msg) ? "not_claimed" : "forbidden";
    case "P0002":
      return "not_found";
    case "55000":
      return "resolved";
    case "55P03":
      return "claimed_by_other";
    case "22023":
      // Bad arguments are a client bug, not a retryable failure.
      return "invalid";
    default:
      return "network";
  }
}

export function supabaseReviewApi(supabase: SupabaseClient, mediaBase: string): ReviewApi {
  async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    let res;
    try {
      res = await supabase.schema("console").rpc(fn, args);
    } catch {
      throw new ReviewError("network");
    }
    if (res.error) throw new ReviewError(reviewErrorCode(res.error));
    return res.data as T;
  }

  return {
    enter: () => rpc("review_enter"),
    list: (lane, includeStuck = true) => rpc("review_list", { p_lane: lane, p_include_stuck: includeStuck }),
    claim: (taskId) => rpc("review_claim", { p_task_id: taskId }),
    release: (taskId) => rpc("review_release", { p_task_id: taskId }),
    get: (taskId) => rpc("review_get", { p_task_id: taskId }),
    async mediaUrl(taskId, mediaId) {
      const ticket = await rpc<string>("review_media_ticket", { p_task_id: taskId, p_media_item_id: mediaId });
      return `${mediaBase}/review/media?ticket=${encodeURIComponent(ticket)}`;
    },
    logReveal: (taskId, mediaId, kind) =>
      rpc("review_log_reveal", { p_task_id: taskId, p_media_item_id: mediaId, p_kind: kind }),
    decide: (taskId, decision) => rpc("review_decide", { p_task_id: taskId, p_decision: decision }),
    skip: (taskId, reason) => rpc("review_skip", { p_task_id: taskId, p_reason: reason }),
    history: (limit, before = null) => rpc("review_my_history", { p_limit: limit, p_before: before }),
  };
}
