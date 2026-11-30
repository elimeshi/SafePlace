/**
 * Dashboards (plan §4.2 8b; migration 20261201100100_console_dashboards.sql):
 * SQL aggregates over stored moderation data, admin and up. Numbers and staff
 * names only; the classification log is metadata (never a path or an image).
 * Part of `AdminApi`; the pure helpers below turn the counts into what the
 * screens show.
 */
import type { ContentGroup, MediaClassification } from "@safeplace/visibility-policy";
import type { CaseLane } from "./admin";

export type DashDays = 1 | 7 | 30;
export type AiAnswerMode = "blind" | "blind_then_feedback" | "shown";

/** One Jerusalem day: intake and SLA [met, due] per lane, platform counts. */
export interface DashDay {
  day: string;
  intake: Partial<Record<CaseLane, number>>;
  sla: Partial<Record<CaseLane, [number, number]>>;
  signups: number;
  posts: number;
  reports: number;
}

export interface DashOps {
  now: string;
  /** Open tasks and cases per lane; late / risk respect the SLA pauses. */
  lanes: Record<CaseLane, { open: number; late: number; risk: number; avg_wait_s: number | null; needs_senior: number }>;
  stuck: number;
  /** Median seconds from enqueue to verdict over the last 24 h (open jobs at their age). */
  worker_lag_s: number | null;
  users: number;
  /** The last 30 days, oldest first. */
  days: DashDay[];
  /**
   * This month: primary calls and escalation calls; usd covers priced calls only
   * (moderation_config.price_per_1k), `unpriced` counts the calls of models without a price.
   */
  cost: { calls: number; escalations: number; usd: number; unpriced: number };
}

export interface ReviewerStats {
  id: string;
  name: string | null;
  active_hours: number;
  decisions: number;
  skips: number;
  /** Decisions made blind that matched the AI, out of those comparable. */
  agree: number;
  agree_of: number;
  changed_on_appeal: number;
  prohibited: number;
}
export interface DashReviewers {
  ai_mode: AiAnswerMode;
  rows: ReviewerStats[];
}

export interface GroupCounts {
  n: number;
  l0: number;
  l12: number;
  uncertain: number;
  l3: number;
}
/** `total` and `dedupe`: every score row. The other counts are over `model`, the rows a model answered. */
export interface DashClassifier {
  total: number;
  dedupe: number;
  model: number;
  human: number;
  refused: number;
  /** Uploads the escalation model re-asked. */
  escalated: number;
  median_latency_s: number | null;
  groups: Partial<Record<ContentGroup, GroupCounts>>;
}

export interface ClassificationLogRow {
  /** The score row; with `at`, the paging key. */
  id: string;
  at: string;
  media_item_id: string;
  provider: string;
  /** The primary model; null for a dedupe row (`copy_of` names the source). */
  model_id: string | null;
  /** The escalation model, when it re-asked the undecided groups. */
  escalated_model_id: string | null;
  copy_of: string | null;
  verdict: "levels" | "refused" | "duplicate" | "unsupported_media";
  confidence: number;
  levels: Partial<Record<ContentGroup, number | "uncertain">> | null;
  outcome: MediaClassification;
  latency_ms: number | null;
}

export interface DashApi {
  dashOps(): Promise<DashOps>;
  dashReviewers(days: DashDays): Promise<DashReviewers>;
  dashClassifier(days: DashDays): Promise<DashClassifier>;
  /** Newest first; `before` is the last row of the previous page. */
  classificationLog(before?: { at: string; id: string } | null, limit?: number): Promise<ClassificationLogRow[]>;
}

export function dashRpcs(rpc: <T>(fn: string, args?: Record<string, unknown>) => Promise<T>): DashApi {
  return {
    dashOps: () => rpc("dash_ops"),
    dashReviewers: (days) => rpc("dash_reviewers", { p_days: days }),
    dashClassifier: (days) => rpc("dash_classifier", { p_days: days }),
    classificationLog: (before = null, limit = 50) =>
      rpc("classification_log", { p_before: before?.at ?? null, p_limit: limit, p_before_id: before?.id ?? null }),
  };
}

// --- pure helpers -----------------------------------------------------------

/** n / of as a share, or null when there is nothing to divide. */
export const share = (n: number, of: number): number | null => (of > 0 ? n / of : null);

/** As the lab: "71%", "3.6%", "0.05%" (whole from 10%, one decimal from 1%, one digit below); "—" for none. */
export function pct(r: number | null): string {
  if (r === null) return "—";
  const p = r * 100;
  return `${p >= 10 ? Math.round(p) : p >= 1 ? Number(p.toFixed(1)) : Number(p.toPrecision(1))}%`;
}

/** Totals of the newest `days` days: SLA [met, due] per lane and platform counts. */
export function lastDays(all: readonly DashDay[], days: number) {
  const slice = all.slice(-days);
  const lane = (l: CaseLane) =>
    slice.reduce<[number, number]>((a, d) => [a[0] + (d.sla[l]?.[0] ?? 0), a[1] + (d.sla[l]?.[1] ?? 0)], [0, 0]);
  const total = (k: "signups" | "posts" | "reports") => slice.reduce((a, d) => a + d[k], 0);
  return {
    days: slice,
    sla: { urgent: lane("urgent"), images: lane("images"), standard: lane("standard"), appeals: lane("appeals") },
    signups: total("signups"),
    posts: total("posts"),
    reports: total("reports"),
  };
}

/** Decisions per active hour, one decimal; null with no hours. */
export const perHour = (decisions: number, hours: number): number | null =>
  hours > 0 ? Math.round((decisions / hours) * 10) / 10 : null;
