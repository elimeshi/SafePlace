import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The caller's own account restriction (Phase 8 plan §4.2, app-facing). The
 * phone reads nothing else about a penalty: suspension banner, blocked sheet
 * and banned screen all render from this one object. Enforcement itself lives
 * in the database (account_write_allowed + restrictive RLS); this is display.
 */

export type RestrictionState = "none" | "suspended" | "banned";

/** The appeal of the current action (public.appeal_status). */
export type PenaltyAppealState = "none" | "pending" | "upheld" | "overturned";

/** What triggered the action: the caller's own content, for the "because" line. */
export interface RestrictionContentRef {
  kind: "post" | "comment" | "message" | "profile_photo";
  /** When the content was written (the date in "a comment you wrote on 14.11"). */
  createdAt: string;
  /** The content's text (server may cut it to ~200 chars; the client shortens it further). Null for media-only. */
  excerpt: string | null;
  /** True when the offending item is an image in that content ("image in post from {date}"). */
  media: boolean;
}

export interface AccountRestriction {
  state: RestrictionState;
  /** Suspension end; null when not suspended. */
  until: string | null;
  /** When the current action was decided (the banned screen's "since"). */
  decidedAt: string | null;
  ruleKey: string | null;
  actionId: string | null;
  contentRef: RestrictionContentRef | null;
  appealState: PenaltyAppealState;
}

/** The jsonb `public.my_account_restriction()` returns (snake_case wire shape). */
export interface AccountRestrictionRow {
  state: RestrictionState;
  until: string | null;
  decided_at: string | null;
  rule_key: string | null;
  action_id: string | null;
  content_ref: { kind: RestrictionContentRef["kind"]; created_at: string; excerpt: string | null; media: boolean } | null;
  appeal_state: PenaltyAppealState;
}

export const NO_RESTRICTION: AccountRestriction = {
  state: "none",
  until: null,
  decidedAt: null,
  ruleKey: null,
  actionId: null,
  contentRef: null,
  appealState: "none",
};

export const PENALTY_APPEAL_MAX_CHARS = 1000;

export function toAccountRestriction(row: AccountRestrictionRow | null): AccountRestriction {
  if (!row) return NO_RESTRICTION;
  const c = row.content_ref;
  return {
    state: row.state,
    until: row.until,
    decidedAt: row.decided_at,
    ruleKey: row.rule_key,
    actionId: row.action_id,
    contentRef: c ? { kind: c.kind, createdAt: c.created_at, excerpt: c.excerpt, media: c.media } : null,
    appealState: row.appeal_state ?? "none",
  };
}

export async function getAccountRestriction(supabase: SupabaseClient): Promise<AccountRestriction> {
  const { data, error } = await supabase.rpc("my_account_restriction");
  if (error) throw new Error(`getAccountRestriction: ${error.message}`);
  return toAccountRestriction(data as AccountRestrictionRow | null);
}

/**
 * Appeal a suspension or ban (text only, ≤ 1000 chars, one per action; §10 q2).
 * Allowed while banned: the one write a banned account keeps. The database
 * re-checks every rule; the length check here only saves a round trip.
 */
export async function appealPenalty(supabase: SupabaseClient, actionId: string, note: string): Promise<void> {
  const text = note.trim();
  if (!text || text.length > PENALTY_APPEAL_MAX_CHARS) throw new Error("appealPenalty: note must be 1–1000 characters");
  const { error } = await supabase.rpc("appeal_penalty", { p_action_id: actionId, p_note: text });
  if (error) throw new Error(`appealPenalty: ${error.message}`);
}
