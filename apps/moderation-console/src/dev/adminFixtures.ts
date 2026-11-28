/**
 * Dev-only admin data (`?fixture=<lab screen>`, loaded only when
 * import.meta.env.DEV) so every admin screen renders without a backend.
 * Names and text are the lab's fictional samples. No media anywhere: admins
 * only ever get chips (fork 2).
 */
import type { AdminApi, AdminCase, AuditRow, CaseRow, MessageContext, UserPage } from "../api/admin";
import { AdminError } from "../api/admin";
import type { AdminPreset } from "../pages/admin/context";

const MIN = 60_000;
const ago = (m: number) => new Date(Date.now() - m * MIN).toISOString();
const ahead = (m: number) => new Date(Date.now() + m * MIN).toISOString();
const at = (daysAgo: number, h: number, m: number, s = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, s, 0);
  return d.toISOString();
};
const iso = (s: string) => new Date(s).toISOString();
const uid = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;

type Row = [CaseRow["lane"], CaseRow["kind"], string, CaseRow["target_kind"], string | null, number, number, string?, CaseRow["appeal_penalty"]?, string?];
// [lane, kind, subject, target, category, minutes ago, minutes left, taken, appealed penalty, rule] — lab CROWS.
const CROWS: Row[] = [
  ["urgent", "report", "אהרון שטרן", "post", "dangerous_content", 72, -12],
  ["urgent", "report", "נתן וייס", "message", "dangerous_content", 49, 11],
  ["standard", "report", "יעקב פרידמן", "comment", "harassment", 300, 1140, "mine"],
  ["standard", "prohibited_media", "מנחם לוי", "post", null, 120, 1320],
  ["standard", "report", "ספרי בני", "post", "spam", 60, 1380],
  ["standard", "abuse_pattern", "שלמה דרעי", null, null, 240, 1200],
  ["appeals", "penalty_appeal", "דוד כץ", null, null, 1440, 2880, "", "suspension_7d", "harassment"],
  ["appeals", "penalty_appeal", "רפאל גבאי", null, null, 960, 4080, "other", "permanent_ban", "physical_threat"],
  // The lab's tab counts are 20 / 2 / 14 / 3 / 1: twelve more rows below the fold.
  ...Array.from({ length: 11 }, (_, i): Row => ["standard", "report", "משתמש לדוגמה", "post", "spam", 30, 1400 + i]),
  ["appeals", "penalty_appeal", "משתמש לדוגמה", null, null, 60, 4200, "", "warning", "spam"],
];

const cases = (): CaseRow[] =>
  CROWS.map(([lane, kind, name, target, category, a, left, taken, penalty, rule], i) => ({
    id: `C-${2041 + i}`,
    kind,
    lane,
    status: taken ? "in_review" : "pending",
    created_at: ago(a),
    sla_due_at: ahead(left),
    resolved_at: null,
    resolution: null,
    subject_user_id: uid(i),
    subject_name: name,
    target_kind: target,
    report_category: category,
    rule_key: kind === "prohibited_media" ? "prohibited_media" : (rule ?? null),
    appeal_penalty: penalty ?? null,
    media_count: 0,
    taken: !!taken,
    taken_by_me: taken === "mine",
    taken_until: taken ? ahead(20) : null,
  }));

const subject = (name: string, strikes: number, proposal: NonNullable<AdminCase["subject"]>["ladder_proposal"], over: Partial<NonNullable<AdminCase["subject"]>> = {}) => ({
  display_name: name,
  account_status: "active",
  suspended_until: null,
  active_strikes: strikes,
  ladder_proposal: proposal,
  actions_total: strikes,
  open_cases: 1,
  ...over,
});

const base = (id: string, over: Partial<AdminCase>): AdminCase => ({
  id,
  kind: "report",
  lane: "standard",
  status: "in_review",
  created_at: at(0, 9, 14),
  sla_due_at: ahead(1140),
  resolved_at: null,
  resolution: null,
  taken: true,
  taken_by_me: true,
  taken_until: ahead(24 + 10 / 60),
  subject_user_id: uid(2),
  subject: subject("יעקב פרידמן", 1, "suspension_24h"),
  target_kind: "comment",
  content: { kind: "comment", id: "x1", created_at: iso("2026-11-14T08:52:00"), removed: false, deleted: false, deleted_by_owner: false },
  text: "אתה לא מבין כלום, עדיף שתשתוק לפני שיקרה לך משהו. כולם כבר יודעים מי אתה.",
  media: [],
  media_waiting: 0,
  report: { category: "harassment", note: "הוא כותב לי ככה כבר שבוע בכל פוסט שאני מעלה" },
  reporter: { hidden: true, reports_last_30d: 3, dismissed_ratio: 0 },
  prohibited: null,
  appeal: null,
  pattern: null,
  sibling_reports: [
    { id: "C-2039", category: "harassment", created_at: ago(180) },
    { id: "C-2033", category: "other", created_at: at(1, 18, 20) },
  ],
  ...over,
});

const appeal = (ban: boolean): AdminCase =>
  base(ban ? "C-2027" : "C-2029", {
    kind: "penalty_appeal",
    lane: "appeals",
    created_at: iso("2026-11-11T12:00:00"),
    subject: ban
      ? subject("רפאל גבאי", 0, "warning", { account_status: "banned" })
      : subject("דוד כץ", 3, "permanent_ban", { suspended_until: ahead(2 * 1440) }),
    target_kind: null,
    content: null,
    text: null,
    report: null,
    reporter: null,
    sibling_reports: [],
    appeal: {
      action_id: ban ? "act-1" : "a-2026-11-10",
      penalty_type: ban ? "permanent_ban" : "suspension_7d",
      rule_key: ban ? "physical_threat" : "harassment",
      decided_at: iso("2026-11-10T10:12:00"),
      ends_at: ban ? null : ahead(2 * 1440),
      strike_expires_at: null,
      appeal_status: "pending",
      note: ban
        ? "זה היה ציטוט מסרט ששלחתי לחבר, לא איום. אני מבקש שתבדקו שוב."
        : "כתבתי את זה בכעס אחרי שהוא העליב אותי קודם. אני מבין שזה לא היה בסדר, אבל שבוע זה מוגזם.",
      content_ref: {
        kind: "comment",
        created_at: iso("2026-11-10T09:40:00"),
        excerpt: ban ? "אני אחכה לך ליד הבית, תראה מה יקרה" : "שוב אתה? אף אחד לא רוצה אותך פה, תעוף מהקבוצה",
        media: false,
        removed: true,
      },
      origin_case_id: null,
      requires_senior: ban,
    },
  });

function caseFor(name: string): AdminCase {
  switch (name) {
    case "aCaseMessage":
    case "aExpandReason":
      return base("C-2038", {
        lane: "urgent",
        subject: subject("נתן וייס", 0, "warning"),
        target_kind: "message",
        content: { kind: "message", id: "m6", created_at: iso("2026-11-13T21:15:00"), removed: false, deleted: false, deleted_by_owner: false },
        text: "אם תספר למישהו תצטער",
        report: { category: "dangerous_content", note: "קיבלתי ממנו איומים אחרי שביקשתי שיפסיק" },
        sibling_reports: [],
      });
    case "aCaseProhibited":
      return base("C-2036", {
        kind: "prohibited_media",
        subject: subject("מנחם לוי", 1, "suspension_24h"),
        target_kind: "post",
        content: { kind: "post", id: "p1", created_at: iso("2026-11-14T10:05:00"), removed: false, deleted: false, deleted_by_owner: false },
        text: "תראו מה קרה אתמול בצומת. שיידעו כולם.",
        media: [{ id: "mi1", levels: null, removed: true }],
        report: null,
        reporter: null,
        prohibited: { group: "violence", decided_at: at(0, 10, 42) },
        sibling_reports: [],
      });
    case "aCaseAppeal":
    case "aCaseAppealBan":
      return appeal(name === "aCaseAppealBan");
    // Not a lab screen: the system-opened review of a penalty whose image was restored on appeal.
    case "aCaseAppealRestored": {
      const k = appeal(false);
      return { ...k, pattern: { system: true, media_restored: true }, appeal: { ...k.appeal!, note: "media restored on classification appeal" } };
    }
    case "aBanConfirm":
      return base("C-2044", { subject: subject("יעקב פרידמן", 3, "permanent_ban") });
    case "aMinors":
      return base("C-2047", { lane: "urgent", report: { category: "dangerous_content", note: null } });
    default:
      return base("C-2041", {});
  }
}

const CHAT: MessageContext = {
  has_more: true,
  messages: (
    [
      ["other", "2026-11-13T21:02", "אני לא מעוניין להמשיך את השיחה הזו"],
      ["subject", "2026-11-13T21:03", "למה? רק שאלתי שאלה"],
      ["subject", "2026-11-13T21:03:30", null],
      ["other", "2026-11-13T21:10", "בבקשה תפסיק לכתוב לי"],
      ["subject", "2026-11-13T21:14", "אני יודע איפה אתה גר"],
      ["subject", "2026-11-13T21:15", "אם תספר למישהו תצטער"],
    ] as const
  ).map(([from, t, text], i, all) => ({
    id: from === "other" ? null : `m${i + 1}`,
    from,
    created_at: iso(t),
    text,
    reported: i === all.length - 1,
    deleted: false,
    removed: false,
    deleted_for_everyone: false,
    deleted_by_owner: false,
    media: text === null ? [{ id: "mc1", levels: null, removed: false }] : [],
  })),
};

/** The lab's user page sample (aUser) and the subject summary of every case. */
function userFor(id: string, name: string): UserPage {
  const dk = name === "דוד כץ";
  const act = (d: string, penalty: UserPage["actions"][number]["penalty_type"], rule: string, exp: string, appeal: UserPage["actions"][number]["appeal_status"] = "none") => ({
    id: `a-${d}`,
    created_at: iso(`${d}T10:12:00`),
    rule_key: rule,
    penalty_type: penalty,
    ends_at: null,
    strike_expires_at: iso(`${exp}T10:12:00`),
    appeal_status: appeal,
    appeal_decided_at: null,
    reduced_to_action_id: null,
    case_id: null,
  });
  const actions = dk
    ? [
        act("2026-11-10", "suspension_7d", "harassment", "2027-02-08", "pending"),
        act("2026-10-28", "suspension_24h", "harassment", "2027-01-26"),
        act("2026-10-02", "warning", "harassment", "2026-12-31"),
        act("2026-05-03", "warning", "spam", "2026-08-01"),
      ]
    : name === "נתן וייס" || name === "רפאל גבאי"
      ? []
      : [act("2026-10-14", "warning", "spam", "2027-01-12")];
  const reports = (n: number, upheld: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `r${i}`,
      kind: "report" as const,
      lane: "standard" as const,
      status: "resolved" as const,
      created_at: ago((i + 1) * 4 * 1440),
      resolution: i < upheld ? "penalized" : "dismissed",
    }));
  return {
    id,
    display_name: name,
    account_status: "active",
    created_at: iso("2026-03-08T12:00:00"),
    state: dk ? "suspended" : "none",
    suspended_until: dk ? ahead(2 * 1440) : null,
    active_strikes: actions.filter((a) => Date.parse(a.strike_expires_at) > Date.now()).map((a) => ({ action_id: a.id, rule_key: a.rule_key, expires_at: a.strike_expires_at })),
    ladder_proposal: dk ? "permanent_ban" : "suspension_24h",
    actions,
    counts: { reports_filed: 4, reports_dismissed_ratio: 0.25, reports_received: 7 },
    cases: [
      ...(dk ? [{ id: "C-2029", kind: "penalty_appeal" as const, lane: "appeals" as const, status: "pending" as const, created_at: ago(1440), resolution: null }] : []),
      ...reports(name === "נתן וייס" ? 2 : 7, name === "נתן וייס" ? 0 : 3),
    ],
    legal_holds: [],
  };
}

const ACTORS = { rachel: uid(101), eli: uid(102), shmuel: uid(103), yosef: uid(104), miriam: uid(105) };
const audit = (): AuditRow[] => {
  const row = (id: number, t: string, actor: string, role: string, action: string, tk: string | null, tid: string | null, detail: AuditRow["detail"] = null, reason: string | null = null): AuditRow => ({
    id,
    at: t,
    actor_id: actor,
    actor_role: role,
    action,
    target_kind: tk,
    target_id: tid,
    detail,
    reason,
  });
  // Lab AROWS, newest first.
  return [
    row(10, at(0, 11, 4, 12), ACTORS.rachel, "reviewer", "review.colour", "review_task", "T-8812", { media_item_id: "m_51c0" }),
    row(9, at(0, 11, 2, 40), ACTORS.rachel, "reviewer", "review.decide", "review_task", "T-8811", { decision: { levels: { sex: 1 } }, copies: 2 }),
    row(8, at(0, 10, 58, 3), ACTORS.eli, "senior_admin", "settings.update", "setting", "high_min", { key: "pipeline_config.high_min", old: "0.800", new: "0.750" }, "יותר מדי תמונות עם נשים ברורות מגיעות לבדיקה אנושית; לפי נתוני השבוע, ה-AI צודק כמעט תמיד מעל 0.75."),
    row(7, at(0, 10, 51, 27), ACTORS.shmuel, "admin", "case.message_context", "case", "C-2038", { before_count: 15 }, "צריך לבדוק אם האיום הגיע אחרי ויכוח קודם"),
    row(6, at(0, 10, 42, 19), ACTORS.yosef, "reviewer", "review.decide", "review_task", "T-8790", { decision: { prohibited: "violence" } }),
    row(5, at(0, 10, 30, 55), ACTORS.eli, "senior_admin", "review.enter", "session", "s-1"),
    row(4, at(0, 10, 12, 8), ACTORS.shmuel, "admin", "case.decide", "case", "C-2029", { resolution: "penalized" }),
    row(3, at(0, 9, 58, 44), ACTORS.shmuel, "admin", "case.reveal_reporter", "case", "C-2033", null, "בדיקת דפוס דיווחים"),
    row(2, at(0, 9, 40, 1), ACTORS.miriam, "reviewer", "review.skip", "review_task", "T-8790", { stuck: false }, "need_other_opinion"),
  ];
};

const never = () => new Promise<never>(() => {});

export function fixtureAdminApi(name: string): AdminApi {
  return {
    list: async () => (name === "aLoading" ? never() : name === "aError" ? Promise.reject(new AdminError("network")) : name === "aCasesEmpty" ? [] : cases()),
    take: async () => ahead(30),
    release: async () => {},
    get: async () => caseFor(name),
    messageContext: async () => CHAT,
    revealReporter: async () => ({ reporter_id: uid(200), display_name: "משה רוזנברג" }),
    decide: async () => ({ resolution: "dismissed" }),
    decideAppeal: async () => {},
    user: async (id) => (name === "aUser" ? userFor(id, "דוד כץ") : userFor(id, caseFor(name).subject?.display_name ?? "")),
    searchUsers: async (q) => [{ user_id: uid(7), display_name: q, account_status: "active", suspended_until: null, matched: "name" }],
    audit: async () => audit(),
  };
}

/** The lab's sample UI state per admin screen (open dialog, typed text, appeal choice). */
export function fixtureAdminPreset(name: string): AdminPreset {
  switch (name) {
    case "aCaseReport":
      return { together: true };
    case "aPenalty":
      return { dialog: "penalty", together: true };
    case "aBanConfirm":
      return { dialog: "ban", typed: "יעקב פריד" };
    case "aMinors":
      return { dialog: "minors" };
    case "aExpandReason":
      return { dialog: "expand", typed: "צריך לבדוק אם האיום הגיע אחרי ויכוח קודם" };
    case "aCaseAppeal":
      return { appeal: { outcome: "reduce", note: "התגובה נכתבה בתגובה לעלבון קודם; הפחתה לשלב הקודם בסולם." } };
    case "aAuditEntry":
      return { auditEntry: 8 };
    default:
      return {};
  }
}
