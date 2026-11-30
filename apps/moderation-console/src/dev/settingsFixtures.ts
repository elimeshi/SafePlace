/**
 * Dev-only settings and staff data (`?fixture=<lab screen>`, loaded only when
 * import.meta.env.DEV). Names are the lab's fictional samples.
 *   /admin/settings?fixture=aSettings|aSettingConfirm|aSettingsRead
 *   /admin/staff?fixture=aStaff|aInvite
 */
import type { ConfigSnapshot, SettingsApi, StaffMember } from "../api/settings";
import type { SettingsPreset } from "../pages/admin/SettingsContext";

const today = (h: number, m: number, daysAgo = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

const config = (): ConfigSnapshot => ({
  values: {
    low_max: 0.2,
    high_min: 0.8,
    model_id: "claude-haiku-5-5",
    escalation_model_id: "claude-sonnet-5-5",
    batch_size: 20,
    region_blur_enabled: false,
    ai_answer_mode: "blind_then_feedback",
    claim_minutes: 10,
    case_lock_minutes: 30,
    sla_urgent_minutes: 60,
    sla_images_minutes: 240,
    sla_standard_minutes: 1440,
    sla_appeals_minutes: 4320,
    sla_at_risk_ratio: 0.75,
    strike_days: 90,
    ladder: ["warning", "suspension_24h", "suspension_7d", "permanent_ban"],
    removed_media_hold_days: 90,
    audit_retention_days: 730,
    abuse_window_days: 30,
    abuse_reports_filed_min: 10,
    abuse_dismissed_ratio_min: 0.8,
    abuse_decided_min: 5,
    abuse_message_requests_min: null,
    price_per_1k: { "claude-haiku-5-5": 1.1, "claude-sonnet-5-5": 4.5 },
  },
  editable: ["low_max", "high_min", "model_id", "escalation_model_id", "batch_size", "ai_answer_mode", "price_per_1k"],
  can_edit: true,
  changes: { high_min: { at: today(9, 12), by_name: "אלי מ." } },
});

// [name, email, role, 2FA, last sign-in, active] — lab staffBody().
const STAFF: [string, string, StaffMember["role"], boolean, string | null, boolean][] = [
  ["אלי מ.", "eli@team.safeplace", "senior_admin", true, today(10, 30), true],
  ["שמואל טל", "shmuel@team.safeplace", "admin", true, today(8, 55), true],
  ["רחל אדלר", "rachel@team.safeplace", "reviewer", true, today(8, 2), true],
  ["יוסף קליין", "yosef@team.safeplace", "reviewer", true, today(7, 58), true],
  ["מרים שפירא", "miriam@team.safeplace", "reviewer", true, today(8, 1), true],
  ["דניאל ברק", "daniel@team.safeplace", "reviewer", false, null, true],
  ["חיים לנדאו", "chaim@team.safeplace", "reviewer", true, new Date(2026, 10, 2, 9, 0).toISOString(), false],
];
const staff = (): StaffMember[] =>
  STAFF.map(([display_name, email, role, mfa, last, active], i) => ({
    user_id: `${String(i).padStart(8, "0")}-0000-4000-8000-00000000057a`,
    display_name,
    email,
    role,
    active,
    mfa,
    last_sign_in_at: last,
    created_at: today(9, 0, 30),
    deactivated_at: active ? null : today(9, 0, 20),
    is_me: i === 0,
  }));

export function fixtureSettingsApi(name: string): SettingsApi {
  const ok = async () => {};
  return {
    config: async () => ({ ...config(), can_edit: name !== "aSettingsRead" }),
    setConfig: ok,
    pauses: async () => [
      { id: "p1", starts_at: today(16, 2, -3), ends_at: today(17, 28, -4), label: "שבת" },
    ],
    addPause: ok,
    removePause: ok,
    staff: async () => staff(),
    setRole: ok,
    deactivate: ok,
    reactivate: ok,
    invite: async (_e, role) => ({ status: "invite", role, link: "https://console.safeplace/invite#k9Qx2…T7" }),
  };
}

export function fixtureSettingsPreset(name: string): SettingsPreset | undefined {
  switch (name) {
    case "aSettings":
      return { draft: { high_min: 0.75 } };
    case "aSettingConfirm":
      return { draft: { high_min: 0.75 }, reason: "לפי נתוני השבוע ה-AI צודק כמעט תמיד מעל 0.75" };
    case "aInvite":
      return {
        invite: {
          name: "נחמה לוין",
          role: "reviewer",
          email: "nechama@team.safeplace",
          result: { status: "invite", role: "reviewer", link: "https://console.safeplace/invite#k9Qx2…T7" },
        },
      };
    default:
      return undefined;
  }
}
