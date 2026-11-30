/**
 * Settings and staff management (Phase 8b; plan §4.2, fork 24, fork 5;
 * supabase/migrations/20261201100200_console_settings_staff.sql). Admins read
 * the settings; senior admins edit them and manage staff. Every RPC re-checks
 * role and aal2 in SQL. The invite is the pipeline's POST /staff/invite, which
 * needs the service role to create an auth account.
 */
import type { SupabaseClient } from "@safeplace/api-client";
import type { StaffRole } from "@safeplace/visibility-policy";

/** `config_get`: every column of pipeline_config and moderation_config, by key. */
export interface ConfigSnapshot {
  values: Record<string, unknown>;
  /** The editable keys (moderation.config_editable_keys); every other one, region blur included, is locked. */
  editable: string[];
  can_edit: boolean;
  /** The latest change per key (lab "שונה היום ע״י אלי מ."). */
  changes: Record<string, { at: string; by_name: string | null }>;
}

export interface SlaPause {
  id: string;
  starts_at: string;
  ends_at: string;
  label: string | null;
}

/** `staff_list`: staff data only, never app data. Admins get the email masked ("eli@…"). */
export interface StaffMember {
  user_id: string;
  display_name: string;
  email: string | null;
  role: StaffRole;
  active: boolean;
  /** A verified 2FA factor: onboarding finished. */
  mfa: boolean;
  last_sign_in_at: string | null;
  created_at: string;
  deactivated_at: string | null;
  is_me: boolean;
}

/** POST /staff/invite: a one-time link, or none when the account is already active or deactivated. */
export type InviteResult =
  | { status: "invite" | "recovery"; role: StaffRole; link: string }
  | { status: "active" | "inactive"; role: StaffRole };

export type SettingsErrorCode =
  | "forbidden"
  | "self"
  | "last_senior"
  | "deactivated"
  | "already_active"
  | "locked"
  | "unchanged"
  | "needs_reason"
  | "invalid"
  | "not_found"
  | "not_eligible"
  | "senior_account"
  | "network";

export class SettingsError extends Error {
  constructor(readonly code: SettingsErrorCode) {
    super(code);
  }
}

export interface SettingsApi {
  config(): Promise<ConfigSnapshot>;
  /** One key per call; a reason is required (audit-logged old → new). */
  setConfig(key: string, value: unknown, reason: string): Promise<void>;
  pauses(): Promise<SlaPause[]>;
  addPause(startsAt: string, endsAt: string, label: string | null, reason: string): Promise<void>;
  removePause(id: string, reason: string): Promise<void>;
  staff(): Promise<StaffMember[]>;
  /** Role changes, deactivation and reactivation each need a reason (audit_log.reason). */
  setRole(userId: string, role: StaffRole, reason: string): Promise<void>;
  deactivate(userId: string, reason: string): Promise<void>;
  reactivate(userId: string, reason: string): Promise<void>;
  invite(email: string, role: StaffRole, displayName: string): Promise<InviteResult>;
}

/** Postgres error → screen error (migration 20261201100200 codes and messages). */
export function settingsErrorCode(error: { code?: string; message?: string }): SettingsErrorCode {
  const msg = error.message ?? "";
  switch (error.code) {
    case "42501":
      return /your own/.test(msg) ? "self" : "forbidden";
    case "55000":
      if (/last active senior/.test(msg)) return "last_senior";
      return /already active/.test(msg) ? "already_active" : "deactivated";
    case "22023":
      if (/locked/.test(msg)) return "locked";
      if (/unchanged/.test(msg)) return "unchanged";
      return /needs a reason/.test(msg) ? "needs_reason" : "invalid";
    case "P0002":
      return "not_found";
    default:
      return "network";
  }
}

const INVITE_STATUS: Record<number, SettingsErrorCode> = { 400: "invalid", 401: "forbidden", 403: "forbidden", 409: "not_eligible" };

/** `pipelineBase`: the moderation-pipeline deployment (VITE_REVIEW_MEDIA_URL), which serves POST /staff/invite. */
export function supabaseSettingsApi(supabase: SupabaseClient, pipelineBase: string): SettingsApi {
  async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    let res;
    try {
      res = await supabase.schema("console").rpc(fn, args);
    } catch {
      throw new SettingsError("network");
    }
    if (res.error) throw new SettingsError(settingsErrorCode(res.error));
    return res.data as T;
  }

  return {
    config: () => rpc("config_get"),
    setConfig: (key, value, reason) => rpc("config_set", { p_key: key, p_value: value, p_reason: reason }),
    pauses: () => rpc("sla_pause_list"),
    addPause: (startsAt, endsAt, label, reason) =>
      rpc("sla_pause_add", { p_starts_at: startsAt, p_ends_at: endsAt, p_label: label, p_reason: reason }),
    removePause: (id, reason) => rpc("sla_pause_remove", { p_id: id, p_reason: reason }),
    staff: () => rpc("staff_list"),
    setRole: (userId, role, reason) => rpc("staff_set_role", { p_user_id: userId, p_role: role, p_reason: reason }),
    deactivate: (userId, reason) => rpc("staff_deactivate", { p_user_id: userId, p_reason: reason }),
    reactivate: (userId, reason) => rpc("staff_reactivate", { p_user_id: userId, p_reason: reason }),
    async invite(email, role, displayName) {
      let res: Response;
      try {
        const token = (await supabase.auth.getSession()).data.session?.access_token;
        if (!token) throw new SettingsError("forbidden");
        res = await fetch(`${pipelineBase.replace(/\/+$/, "")}/staff/invite`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ email, role, display_name: displayName }),
        });
      } catch (e) {
        throw e instanceof SettingsError ? e : new SettingsError("network");
      }
      if (res.status === 409) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new SettingsError(body?.error === "senior_account" ? "senior_account" : "not_eligible");
      }
      if (!res.ok) throw new SettingsError(INVITE_STATUS[res.status] ?? "network");
      return (await res.json()) as InviteResult;
    },
  };
}
