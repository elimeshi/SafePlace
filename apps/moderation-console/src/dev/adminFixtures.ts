/**
 * Dev-only admin data (`?fixture=<lab screen>`, loaded only when
 * import.meta.env.DEV) so every admin screen renders without a backend.
 * Names and text are the lab's fictional samples. No media anywhere: admins
 * only ever get chips (fork 2).
 */
import { slaState } from "@safeplace/visibility-policy";
import type { AbusePattern, AdminApi, AdminCase, AuditRow, CaseRow, MessageContext, PatternReport, UserPage } from "../api/admin";
import { AdminError } from "../api/admin";
import type { AdminPreset } from "../pages/admin/context";
import { fixtureDashApi } from "./dashFixtures";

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

type Row = [
  CaseRow["lane"], CaseRow["kind"], string, CaseRow["target_kind"], string | null, number, number,
  { taken?: "mine" | string; penalty?: CaseRow["appeal_penalty"]; rule?: string; excerpt?: string; audience?: CaseRow["audience"]; siblings?: number; group?: CaseRow["prohibited_group"] }?,
];
// [lane, kind, subject, target, category, minutes ago, minutes left, extras] — lab CROWS.
const CROWS: Row[] = [
  ["urgent", "report", "אהרון שטרן", "post", "dangerous_content", 72, -12, { audience: "public", excerpt: "מי שיגיע מחר שיביא איתו משהו להגנה" }],
  ["urgent", "report", "נתן וייס", "message", "dangerous_content", 49, 11, { excerpt: "אם תספר למישהו תצטער" }],
  ["standard", "report", "יעקב פרידמן", "comment", "harassment", 300, 1140, { taken: "mine", siblings: 2, audience: "public", excerpt: "אתה לא מבין כלום, עדיף שתשתוק לפני שיקרה לך משהו. כולם כבר יודעים מי אתה. ועוד" }],
  ["standard", "prohibited_media", "מנחם לוי", "post", null, 120, 1320, { audience: "group", group: "violence" }],
  ["standard", "report", "ספרי בני", "post", "spam", 60, 1380, { siblings: 4, audience: "public", excerpt: "מבצע! 50% הנחה על כל הספרים בחנות שלנו עד סוף החודש, רק אצלנו ובמחירים שלא תמצאו בשום מקום" }],
  ["standard", "abuse_pattern", "שלמה דרעי", null, null, 240, 1200],
  ["appeals", "penalty_appeal", "דוד כץ", null, null, 1440, 2880, { penalty: "suspension_7d", rule: "harassment" }],
  ["appeals", "penalty_appeal", "רפאל גבאי", null, null, 960, 4080, { taken: "אלי מ.", penalty: "permanent_ban", rule: "physical_threat" }],
  // The lab's tab counts are 20 / 2 / 14 / 3 / 1: twelve more rows below the fold.
  ...Array.from({ length: 11 }, (_, i): Row => ["standard", "report", "משתמש לדוגמה", "post", "spam", 30, 1400 + i, { audience: "public", excerpt: "פרסומת" }]),
  ["appeals", "penalty_appeal", "משתמש לדוגמה", null, null, 60, 4200, { penalty: "warning", rule: "spam" }],
];

// Lab aCasePattern: 23 filed in 30 days, 91% dismissed, 2 users (21 on one), 2 upheld.
const PATTERN: AbusePattern = {
  reports_filed: 23,
  reports_dismissed: 21,
  reports_upheld: 2,
  dismissed_ratio: 0.91,
  users_reported: 2,
  top_user_reports: 21,
  message_requests_sent: 0,
  window_days: 30,
  since: ago(30 * 1440),
  thresholds: { reports_filed_min: 10, decided_min: 5, dismissed_ratio_min: 0.8, message_requests_min: null },
};
const PATTERN_REPORTS: PatternReport[] = (
  [
    ["2026-11-14", "אברהם כהן", "contains_women", "dismissed_no_women"],
    ["2026-11-13", "אברהם כהן", "misinformation", "dismissed"],
    ["2026-11-13", "אברהם כהן", "harassment", "dismissed"],
    ["2026-11-11", "משה גרין", "spam", "upheld_removed"],
    ["2026-11-10", "אברהם כהן", "other", "dismissed"],
    ["2026-11-09", "אברהם כהן", "contains_women", "dismissed"],
  ] as const
).map(([day, name, category, outcome]) => ({ day, target_name: name, category, outcome }));

const cases = (): CaseRow[] =>
  CROWS.map(([lane, kind, name, target, category, a, left, x = {}], i) => ({
    id: `C-${2041 + i}`,
    kind,
    lane,
    status: x.taken ? "in_review" : "pending",
    created_at: ago(a),
    sla_due_at: ahead(left),
    resolved_at: null,
    resolution: null,
    subject_user_id: uid(i),
    subject_name: name,
    target_kind: target,
    report_category: category,
    rule_key: kind === "prohibited_media" ? "prohibited_media" : (x.rule ?? null),
    appeal_penalty: x.penalty ?? null,
    media_count: 0,
    taken: !!x.taken,
    taken_by_me: x.taken === "mine",
    taken_until: x.taken ? ahead(20) : null,
    excerpt: x.excerpt?.slice(0, 80) ?? null,
    audience: x.audience ?? null,
    sibling_count: x.siblings ?? 0,
    taken_by_name: x.taken ? (x.taken === "mine" ? "אלי מ." : x.taken) : null,
    prohibited_group: x.group ?? null,
    pattern: kind === "abuse_pattern" ? PATTERN : null,
    sla_state: slaState(new Date(ago(a)), new Date(ahead(left)), new Date(), [], 0.75),
  }));

type Subject = NonNullable<AdminCase["subject"]>;
const decision = (penalty: Subject["last_decisions"][number]["penalty_type"], rule: string, d: string) => ({
  penalty_type: penalty,
  rule_key: rule,
  created_at: iso(`${d}T10:00:00`),
});
const subject = (name: string, strikes: number, proposal: Subject["ladder_proposal"], over: Partial<Subject> = {}): Subject => ({
  display_name: name,
  account_status: "active",
  suspended_until: null,
  active_strikes: strikes,
  ladder_proposal: proposal,
  actions_total: strikes,
  open_cases: 1,
  created_at: iso("2026-03-08T12:00:00"),
  next_strike_expiry: strikes ? iso("2027-01-12T10:00:00") : null,
  last_decisions: strikes ? [decision("warning", "spam", "2026-10-14")] : [],
  reports_90d: { filed: 3, filed_dismissed_ratio: 0, received: 7, received_upheld: 3 },
  ...over,
});
const ctx = (audience: NonNullable<NonNullable<AdminCase["content"]>["context"]>["audience"], over = {}) => ({
  audience,
  group_name: null,
  post_author_name: null,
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
  content: {
    kind: "comment",
    id: "x1",
    created_at: iso("2026-11-14T08:52:00"),
    removed: false,
    deleted: false,
    deleted_by_owner: false,
    context: ctx("public", { post_author_name: "משה רוזנברג" }),
  },
  text: "אתה לא מבין כלום, עדיף שתשתוק לפני שיקרה לך משהו. כולם כבר יודעים מי אתה.",
  media: [],
  media_waiting: 0,
  report: { category: "harassment", note: "הוא כותב לי ככה כבר שבוע בכל פוסט שאני מעלה" },
  reporter: { hidden: true, reports_last_30d: 3, dismissed_ratio: 0 },
  prohibited: null,
  appeal: null,
  pattern: null,
  pattern_reports: null,
  pattern_reports_pending: null,
  pattern_false_reporting: null,
  sibling_reports: [
    { id: "C-2039", category: "harassment", created_at: ago(180) },
    { id: "C-2033", category: "other", created_at: at(1, 18, 20) },
  ],
  ladder: ["warning", "suspension_24h", "suspension_7d", "permanent_ban"],
  notes: [],
  ...over,
});

const appeal = (ban: boolean): AdminCase =>
  base(ban ? "C-2027" : "C-2029", {
    kind: "penalty_appeal",
    lane: "appeals",
    created_at: iso("2026-11-11T12:00:00"),
    subject: ban
      ? subject("רפאל גבאי", 0, "warning", { account_status: "banned", last_decisions: [] })
      : subject("דוד כץ", 3, "permanent_ban", {
          suspended_until: ahead(2 * 1440),
          last_decisions: [decision("suspension_24h", "harassment", "2026-10-28"), decision("warning", "harassment", "2026-10-02")],
        }),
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
      decided_by_name: ban ? "אלי מ." : "שמואל טל",
    },
  });

function caseFor(name: string): AdminCase {
  switch (name) {
    case "aCaseMessage":
    case "aExpandReason":
      return base("C-2038", {
        lane: "urgent",
        subject: subject("נתן וייס", 0, "warning", { reports_90d: { filed: 0, filed_dismissed_ratio: 0, received: 2, received_upheld: 0 } }),
        target_kind: "message",
        content: {
          kind: "message",
          id: "m6",
          created_at: iso("2026-11-13T21:15:00"),
          removed: false,
          deleted: false,
          deleted_by_owner: false,
          context: null,
        },
        text: "אם תספר למישהו תצטער",
        report: { category: "dangerous_content", note: "קיבלתי ממנו איומים אחרי שביקשתי שיפסיק" },
        sibling_reports: [],
      });
    case "aCaseProhibited":
      return base("C-2036", {
        kind: "prohibited_media",
        subject: subject("מנחם לוי", 1, "suspension_24h"),
        target_kind: "post",
        content: {
          kind: "post",
          id: "p1",
          created_at: iso("2026-11-14T10:05:00"),
          removed: false,
          deleted: false,
          deleted_by_owner: false,
          context: ctx("group", { group_name: "שכונת רמות" }),
        },
        text: "תראו מה קרה אתמול בצומת. שיידעו כולם.",
        media: [{ id: "mi1", levels: null, removed: true }],
        report: null,
        reporter: null,
        prohibited: { group: "violence", decided_at: at(0, 10, 42), reviewer_name: "יוסף קליין", source: "ai_prohibited_content", copies: 2 },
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
    case "aCasePattern":
      return base("C-2030", {
        kind: "abuse_pattern",
        created_at: ago(240),
        subject: subject("שלמה דרעי", 0, "warning", { reports_90d: { filed: 23, filed_dismissed_ratio: 0.91, received: 0, received_upheld: 0 } }),
        target_kind: null,
        content: null,
        text: null,
        report: null,
        reporter: null,
        sibling_reports: [],
        pattern: PATTERN,
        pattern_reports: PATTERN_REPORTS,
        pattern_reports_pending: 2,
        pattern_false_reporting: { open_cases: 0, active_strikes: 0 },
      });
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

/** The lab's user page sample (aUser). */
function userPage(id: string): UserPage {
  const act = (
    d: string,
    penalty: UserPage["actions"][number]["penalty_type"],
    rule: string,
    exp: string,
    by: string,
    over: Partial<UserPage["actions"][number]> = {}
  ): UserPage["actions"][number] => ({
    id: `a-${d}`,
    created_at: iso(`${d}T10:12:00`),
    rule_key: rule,
    penalty_type: penalty,
    ends_at: null,
    strike_expires_at: iso(`${exp}T10:12:00`),
    appeal_status: "none",
    appeal_decided_at: null,
    reduced_to_action_id: null,
    case_id: null,
    content_removed: false,
    content_kind: "comment",
    decided_by_name: by,
    ...over,
  });
  const actions = [
    act("2026-11-10", "suspension_7d", "harassment", "2027-02-08", "שמואל טל", { appeal_status: "pending" }),
    act("2026-10-28", "suspension_24h", "harassment", "2027-01-26", "שמואל טל", { content_removed: true }),
    act("2026-10-02", "warning", "harassment", "2026-12-31", "אלי מ."),
    act("2026-05-03", "warning", "spam", "2026-08-01", "אלי מ."),
  ];
  return {
    id,
    display_name: "דוד כץ",
    account_status: "active",
    created_at: iso("2026-03-08T12:00:00"),
    state: "suspended",
    suspended_until: ahead(2 * 1440),
    active_strikes: actions
      .filter((a) => Date.parse(a.strike_expires_at!) > Date.now())
      .map((a) => ({ action_id: a.id, rule_key: a.rule_key, expires_at: a.strike_expires_at! })),
    ladder_proposal: "permanent_ban",
    actions,
    counts: { reports_filed: 6, reports_filed_90d: 4, reports_dismissed_ratio: 0.25, reports_received: 7 },
    cases: [
      { id: "C-2029", kind: "penalty_appeal", lane: "appeals", status: "pending", created_at: ago(1440), resolution: null },
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `r${i}`,
        kind: "report" as const,
        lane: "standard" as const,
        status: "resolved" as const,
        created_at: ago((i + 1) * 4 * 1440),
        resolution: i < 3 ? "penalized" : "dismissed",
      })),
    ],
    legal_holds: [],
  };
}

const ACTORS = {
  rachel: [uid(101), "רחל אדלר"],
  eli: [uid(102), "אלי מ."],
  shmuel: [uid(103), "שמואל טל"],
  yosef: [uid(104), "יוסף קליין"],
  miriam: [uid(105), "מרים שפירא"],
} as const;
const audit = (): AuditRow[] => {
  const row = (
    id: number,
    t: string,
    [actor, name]: readonly [string, string],
    role: string,
    action: string,
    tk: string | null,
    tid: string | null,
    detail: AuditRow["detail"] = null,
    reason: string | null = null
  ): AuditRow => ({ id, at: t, actor_id: actor, actor_name: name, actor_role: role, action, target_kind: tk, target_id: tid, detail, reason });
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
    user: async (id) => userPage(id),
    searchUsers: async (q) => [{ user_id: uid(7), display_name: q, account_status: "active", suspended_until: null, matched: "name" }],
    audit: async (f) => audit().filter((r) => (!f.from || r.at >= f.from) && (!f.to || r.at < f.to)),
    note: async () => {},
    ...fixtureDashApi(name),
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
