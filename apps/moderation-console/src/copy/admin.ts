/**
 * Admin-area copy (ADR 0007), verbatim from the locked lab
 * (docs/design/phase-8-admin/admin-lab.html) unless marked "Not in the lab",
 * which Eli signs off before ship. Rule names are moderation.rules.name_he (§10 q4).
 */
import type { PenaltyType } from "@safeplace/visibility-policy";
import type { AdminErrorCode, Audience, CaseKind, CaseLane, ReportOutcome, TargetKind } from "../api/admin";
import type { SettingsErrorCode } from "../api/settings";

const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
/** "השנייה", "הרביעית" are in the lab; the rest are not. */
const ORDINALS = ["הראשונה", "השנייה", "השלישית", "הרביעית", "החמישית", "השישית", "השביעית", "השמינית", "התשיעית", "העשירית"];

export const adminCopy = {
  months: MONTHS,
  ordinal: (n: number) => ORDINALS[n - 1] ?? `מספר ${n}`,
  casesTitle: "תיקים",
  tabs: { all: "הכול", urgent: "דחוף", standard: "רגיל", appeals: "ערעורים", patterns: "דפוסים" },
  filters: {
    mine: "רק שלי",
    open: "לא מטופלים",
    kind: (v: string) => `סוג: ${v}`,
    category: (v: string) => `קטגוריה: ${v}`,
    all: "הכול",
  },
  columns: {
    lane: "נתיב",
    kind: "סוג",
    subject: "נושא",
    summary: "תקציר",
    others: "דיווחים נוספים",
    due: "יעד טיפול",
    takenBy: "מטופל על ידי",
  },
  row: {
    mine: "אצלך",
    /** Not in the lab: fallback when the holder has no staff name. */
    taken: "תפוס",
    requiresSenior: "דורש מנהל בכיר",
    level3: "רמה 3",
    /** Not in the lab. */
    resolved: "טופל",
  },
  empty: { heading: "אין תיקים פתוחים", body: "כל הדיווחים והערעורים טופלו. תיקים חדשים יופיעו כאן לפי דחיפות." },
  error: {
    heading: "לא הצלחנו לטעון את הנתונים",
    body: "בדוק את החיבור ונסה שוב. אם הבעיה נמשכת, ייתכן שתוקף הכניסה פג ויש להתחבר מחדש.",
    retry: "ניסיון נוסף",
  },
  lanes: { urgent: "דחוף", images: "תמונות", standard: "רגיל", appeals: "ערעורים", patterns: "דפוסים" } satisfies Record<
    CaseLane | "patterns",
    string
  >,
  kinds: {
    report: "דיווח",
    prohibited_media: "תוכן אסור",
    abuse_pattern: "דפוס חשוד",
    penalty_appeal: "ערעור על עונש",
  } satisfies Record<CaseKind, string>,
  categories: {
    contains_women: "תוכן הכולל נשים",
    harassment: "הטרדה / איומים",
    dangerous_content: "תוכן מסוכן",
    spam: "ספאם / פרסומי",
    misinformation: "מידע שגוי",
    other: "אחר",
    false_reporting: "דיווח כוזב",
  } as Record<string, string>,
  /** Target kinds. "פוסט" alone, "משתמש" and "תמונת פרופיל" are not in the lab (it adds the audience). */
  targets: {
    post: "פוסט",
    comment: "תגובה",
    message: "הודעה פרטית",
    user: "משתמש",
    profile_photo: "תמונת פרופיל",
  } satisfies Record<TargetKind, string>,
  /** A post by its first audience (lab: "פוסט ציבורי", "פוסט בקבוצה"; the other two are not in the lab). */
  postIn: {
    public: "פוסט ציבורי",
    group: "פוסט בקבוצה",
    followers_only: "פוסט לעוקבים",
    family_space: "פוסט במרחב משפחתי פרטי",
  } satisfies Record<Audience, string>,
  /** Where a post lives, case header (lab aCaseProhibited "קבוצה · שכונת רמות"); a family space is never named. */
  postWhere: {
    public: () => "פוסט ציבורי",
    group: (name: string) => `קבוצה · ${name}`,
    followers_only: () => "פוסט לעוקבים",
    family_space: () => "מרחב משפחתי פרטי",
  } satisfies Record<Audience, (name: string) => string>,
  /** Lab aCaseReport: "תגובה בפוסט ציבורי של משה רוזנברג". */
  commentIn: (post: string, author: string | null) => `תגובה ב${post}${author ? ` של ${author}` : ""}`,
  quote: (excerpt: string, cut: boolean) => `"${excerpt}${cut ? "…" : ""}"`,
  rules: {
    prohibited_media: "תוכן אסור",
    harassment: "הטרדה",
    spam: "ספאם / פרסומי",
    misinformation: "מידע שגוי",
    false_reporting: "דיווח כוזב",
    classifier_evasion: "עקיפת המסווג",
    other_inappropriate: "התנהגות לא הולמת אחרת",
    severe_harassment: "הטרדה חמורה",
    physical_threat: "איומים פיזיים",
    minors_risk: "סיכון לקטינים",
    dangerous_misinformation: "מידע שגוי מסוכן",
  } as Record<string, string>,
  penalties: {
    warning: "אזהרה",
    suspension_24h: "השעיה 24 שעות",
    suspension_7d: "השעיה 7 ימים",
    permanent_ban: "חסימה קבועה",
    /** Not in the lab. */
    content_removed: "הסרת תוכן",
  } satisfies Record<PenaltyType, string>,
  /** The ladder strip (lab `.c-ladder`). */
  ladderShort: { warning: "אזהרה", suspension_24h: "24 שעות", suspension_7d: "7 ימים", permanent_ban: "חסימה" },
  status: {
    active: "פעיל",
    suspended: (until: string) => `מושעה עד ${until}`,
    banned: "חסום",
  },
  case: {
    crumb: "תיקים",
    title: (id: string) => `תיק #${id}`,
    taken: (clock: string) => `אצלך · ${clock}`,
    release: "שחרור",
    /** Not in the lab. */
    takenByOther: "התיק אצל מנהל אחר",
    /** Not in the lab. */
    takeGone: "הנעילה פגה",
    /** Not in the lab. */
    retake: "לקיחה מחדש",
    /** Not in the lab. */
    closed: "התיק טופל",
    reported: "התוכן המדווח",
    noMedia: "אין מדיה בתוכן הזה.",
    /** Not in the lab: the row is gone; the case snapshot is shown. */
    deleted: "התוכן נמחק. מוצג העותק שנשמר בעת הדיווח.",
    /** Not in the lab: the owner deleted it; kept under a legal hold. */
    deletedByOwner: "נמחק על ידי המשתמש",
    /** Not in the lab: a classification appeal restored the image this penalty rests on. */
    mediaRestored: "התמונה שוחזרה בערעור על הסיווג. יש לבדוק מחדש את העונש.",
    /** Not in the lab. */
    removed: "התוכן הוסר.",
    /** Not in the lab: a report on the account itself (its avatar is a chip). */
    userTarget: "הדיווח הוא על החשבון עצמו.",
    report: "הדיווח",
    category: "קטגוריה",
    reporterNote: "הערת המדווח",
    reporter: "המדווח",
    reporterHidden: (reports: number, dismissedPct: number) => `זהות מוסתרת · ${reports} דיווחים ב-30 יום · ${dismissedPct}% נדחו`,
    reveal: "חשיפת זהות",
    siblings: (n: number) => `דיווחים פתוחים נוספים על אותו תוכן · ${n}`,
    decideTogether: (n: number) => (n === 3 ? "להכריע בכל שלושת הדיווחים יחד" : `להכריע בכל ${n} הדיווחים יחד`),
    subject: "נושא התיק",
    userPage: "דף משתמש",
    memberSince: (month: string) => `חבר מאז ${month}`,
    activeStrikes: "עבירות פעילות",
    nextExpiry: (date: string) => `הקרובה פגה ב-${date}`,
    past: "החלטות קודמות",
    none: "אין",
    reportsOn: "דיווחים עליו",
    reportsOnValue: (n: number, upheld: number) => `${n} ב-90 יום · ${upheld} נמצאו מוצדקים`,
    thisCase: "בתיק הזה",
    openedFrom: {
      report: "נפתח מדיווח",
      /** Not in the lab. */
      prohibited_media: "נפתח מפסיקת צוות הסיווג",
      /** Not in the lab. */
      abuse_pattern: "נפתח מסף שנחצה",
      /** Not in the lab. */
      penalty_appeal: "נפתח מערעור",
    } satisfies Record<CaseKind, string>,
    takenBy: (name: string) => `נלקח על ידי ${name}`,
    /** Not in the lab. */
    waiting: (n: number) => `ממתין לסיווג של ${n} פריטי מדיה`,
  },
  decide: {
    dismiss: "סגירה ללא פעולה",
    falseReport: "דיווח כוזב",
    remove: "הסרת התוכן",
    sendMedia: "שליחת מדיה לסיווג",
    penalty: "ענישה…",
  },
  chip: {
    image: "תמונה",
    media: "מדיה",
    removed: "הוסרה",
    separately: "נבדקת בנפרד",
    level: (group: string, n: number) => `${group} ${n}`,
  },
  transcript: {
    title: "שיחה פרטית",
    shown: (n: number) => `מוצגות ${n} הודעות · כל הרחבה נרשמת ביומן`,
    more: "הצגת 10 הודעות קודמות",
    other: "משתמש ב",
    reported: "ההודעה המדווחת",
    /** Not in the lab. */
    deleted: "ההודעה נמחקה",
    /** Not in the lab: the sender deleted it; kept under a legal hold. */
    deletedByOwner: "נמחקה על ידי המשתמש",
    /** Not in the lab: the transcript failed to load; a message case is not decided blind. */
    failed: "לא הצלחנו לטעון את השיחה. אי אפשר להכריע בלי לראות אותה.",
  },
  expand: {
    title: "הצגת הודעות קודמות",
    body: "ההרחבה חושפת 10 הודעות פרטיות נוספות מהשיחה. כתוב למה זה נחוץ להכרעה. הפעולה נרשמת ביומן.",
    reason: "סיבה",
    cancel: "ביטול",
    confirm: "הצגה",
  },
  /** Not in the lab: the reporter reveal asks for a reason like the transcript does (§10 q9). */
  revealDialog: {
    title: "חשיפת זהות המדווח",
    body: "כתוב למה זה נחוץ להכרעה. הפעולה נרשמת ביומן.",
    reason: "סיבה",
    cancel: "ביטול",
    confirm: "חשיפה",
  },
  /** Not in the lab: removal without a penalty still names the rule. */
  removeDialog: {
    title: "הסרת התוכן",
    body: "התוכן יוסתר מכולם. לא נרשמת עבירה.",
    cancel: "ביטול",
    confirm: "הסרת התוכן",
  },
  prohibited: {
    title: "פסיקת צוות הסיווג",
    pill: (group: string) => `תוכן אסור · ${group} · רמה 3`,
    happened: "מה כבר קרה",
    reviewer: "סוקר",
    source: "מקור המשימה",
    /** "חשד לתוכן אסור (AI)": AI-raised task reasons get the suffix. */
    sourceAi: (reason: string) => `${reason} (AI)`,
    /** Only the post line with copies is in the lab; the other targets and the copy-less forms are not. */
    happenedValue: (target: TargetKind, copies: number) =>
      `${
        {
          post: "המדיה הוסרה מהפוסט",
          comment: "המדיה הוסרה מהתגובה",
          message: "המדיה הוסרה מההודעה",
          profile_photo: "תמונת הפרופיל הוסרה",
          user: "המדיה הוסרה",
        }[target]
      }${copies === 1 ? " ומעותק זהה אחד" : copies > 1 ? ` ומ-${copies} עותקים זהים` : ""}. הבייטים נשמרים 90 יום.`,
    lock: "התמונה אינה מוצגת באזור הניהול.",
    lockRest: "ההכרעה כאן היא על המשתמש, על בסיס פסיקת הסוקר.",
    post: "הפוסט",
    proposal: "הצעת המערכת",
    proposalText: (strikes: string, next: string, step: string) => `${strikes}. אם תאושר עבירה, זו תהיה ${next}: ${step}.`,
  },
  strikes: (n: number) => (n === 0 ? "אין עבירות פעילות" : n === 1 ? "עבירה פעילה אחת" : `${n} עבירות פעילות`),
  penaltyDialog: {
    title: (name: string) => `ענישה · ${name}`,
    ladder: "מסלול הדרגתי",
    direct: "מסלול ישיר (עבירות חמורות)",
    scale: "סולם העבירות",
    thisWillBe: (strikes: string, next: string) => `${strikes}. העבירה הזו תהיה ${next}.`,
    proposal: (step: string) => `הצעה: ${step}.`,
    lower: "הקלה מההצעה (דורש נימוק)",
    remove: "הסרת התוכן המדווח",
    /** Not in the lab. */
    penalty: "העונש",
    /** Not in the lab. */
    strike: "נחשב גם כעבירה בסולם",
    /** Not in the lab. */
    reason: "נימוק",
    preview: "מה המשתמש יראה",
    previewTitle: "החשבון מוגבל זמנית",
    /** The phone's banned screen title (lab mBanned). */
    previewBanned: "החשבון נחסם",
    previewReason: (rule: string) => `הסיבה: ${rule}`,
    previewBecause: (what: string) => `בגלל: ${what}`,
    previewUntil: (when: string) => `עד: ${when}`,
    previewAppeal: "אפשר לערער מתוך האפליקציה.",
    hint: "הודעות על אזהרות יגיעו לתיבת הדואר כשתיפתח (שלב 7).",
    cancel: "ביטול",
    apply: (penalty: string) => `החלת ${penalty}`,
  },
  /** The "because" line, as the phone shows it (mobile restriction copy). */
  because: {
    comment: (date: string) => `תגובה שכתבת ב-${date}`,
    message: (date: string) => `הודעה ששלחת ב-${date}`,
    /** Not in the lab. */
    post: (date: string) => `פוסט שפרסמת ב-${date}`,
    /** Not in the lab. */
    media: (date: string) => `תמונה מ-${date}`,
  },
  ban: {
    title: "חסימה קבועה",
    body: (ordinal: string, name: string) => [
      `זו העבירה ${ordinal} הפעילה של `,
      name,
      ". החסימה מסתירה את הפרופיל, הפוסטים והתגובות שלו מכולם. אפשר לערער, וערעור על חסימה נבדק על ידי מנהל בכיר.",
    ],
    /** Not in the lab: a ban from a direct rule (no ladder ordinal). */
    bodyDirect: (name: string) => [
      "חסימה קבועה של ",
      name,
      ". החסימה מסתירה את הפרופיל, הפוסטים והתגובות שלו מכולם. אפשר לערער, וערעור על חסימה נבדק על ידי מנהל בכיר.",
    ],
    field: (name: string) => `כדי לאשר, הקלד את שם המשתמש: ${name}`,
    cancel: "ביטול",
    confirm: "חסימה קבועה",
  },
  minors: {
    title: "סיכון לקטינים",
    banner: "חסימה מיידית קבועה · שמירת ראיות בעיכוב משפטי · תיעוד דיווח לרשויות",
    checks: [
      "החשבון ייחסם לצמיתות והתוכן שלו יוסתר מכולם",
      "התוכן והמדיה יישמרו בעיכוב משפטי ולא יימחקו עד שמנהל בכיר ישחרר",
      "מנהלים בכירים יקבלו התראה בלוח הבקרה",
    ],
    agency: "הגוף שאליו דווח",
    agencyPh: "לדוגמה: משטרת ישראל",
    date: "תאריך הדיווח",
    reference: "מספר אסמכתא",
    by: "מי דיווח",
    note: "הערה",
    notePh: "מה נמסר ובאיזה ערוץ",
    offline: "הדיווח לרשויות נעשה מחוץ למערכת. כאן רק מתעדים אותו.",
    cancel: "ביטול",
    confirm: "חסימה ותיעוד",
  },
  appeal: {
    original: "ההחלטה המקורית",
    decidedBy: (name: string | null, date: string) => (name ? `הוחלט על ידי ${name} · ${date}` : date),
    penalty: "עונש",
    until: (date: string) => `עד ${date}`,
    rule: "כלל",
    direct: "מסלול ישיר",
    content: "התוכן",
    userAppeal: "הערעור של המשתמש",
    decision: "ההכרעה",
    senior: "ערעור על חסימה קבועה דורש מנהל בכיר. אפשר לעיין בתיק ולהוסיף הערה.",
    uphold: "אישור ההחלטה",
    upholdD: "העונש נשאר בתוקף",
    reduce: "הפחתה",
    reduceD: (to: string, from: string) => `${to} במקום ${from}`,
    overturn: "ביטול מלא",
    overturnD: "העבירה נמחקת והתוכן משוחזר",
    note: "נימוק",
    footer: "ההחלטה תישמר ביומן. המשתמש יקבל את התוצאה בתיבת הדואר כשתיפתח.",
    save: "שמירת ההכרעה",
    /** Not in the lab: a plain admin saves a note on a ban appeal. */
    saveNote: "שמירת הערה",
    /** Not in the lab: notes left on the case. */
    notes: "הערות בתיק",
    noteBy: (name: string, when: string) => `${name} · ${when}`,
  },
  user: {
    crumb: "משתמשים",
    /** After the user id: "u_7f3a19c2 · חבר מאז 03.2026". */
    memberSince: (month: string) => ` · חבר מאז ${month}`,
    strikes: "עבירות פעילות",
    strikeDays: "עבירה פעילה 90 יום",
    expires: (date: string) => `פגה ב-${date}`,
    expired: "פגה",
    appealPending: "ערעור ממתין",
    columns: { at: "תאריך", decision: "החלטה", rule: "כלל", by: "על ידי", appeal: "ערעור" },
    /** "+ הסרת תגובה" (lab); the other kinds are not in the lab. */
    plusRemoval: { post: "הסרת פוסט", comment: "הסרת תגובה", message: "הסרת הודעה", user: "הסרת תוכן", profile_photo: "הסרת תמונה" } satisfies Record<
      TargetKind,
      string
    >,
    appealState: {
      pending: "ממתין",
      /** Not in the lab. */
      upheld: "נדחה",
      /** Not in the lab. */
      overturned: "בוטל",
    },
    reports: "דיווחים",
    filed: "דיווחים שהגיש",
    filedValue: (n: number, pct: number) => `${n} ב-90 יום · ${pct}% נדחו`,
    received: "דיווחים עליו",
    receivedValue: (n: number, upheld: number) => `${n} ב-90 יום · ${upheld} מוצדקים`,
    openCases: "תיקים פתוחים",
    holds: "עיכובים משפטיים",
    none: "אין",
    noLists: "רשימות עוקבים, נעקבים וחברויות אינן מוצגות. מספר בלי רשימה.",
    /** Not in the lab: the user page failed to load or the id is unknown. */
    notFound: "המשתמש לא נמצא",
  },
  /** Not in the lab: the rail search's results page. */
  search: {
    title: "משתמשים",
    prompt: "חיפוש משתמש",
    promptBody: "הקלד בתיבת החיפוש שם מלא, מזהה משתמש או מזהה של פוסט, תגובה או הודעה.",
    empty: "לא נמצאו משתמשים",
    emptyBody: "החיפוש מחפש התאמה מדויקת לשם, למזהה משתמש או למזהה תוכן.",
    columns: { name: "שם", status: "מצב", matched: "נמצא לפי" },
    matched: { name: "שם", user_id: "מזהה משתמש", post: "מחבר הפוסט", comment: "מחבר התגובה", message: "שולח ההודעה" },
  },
  audit: {
    title: "יומן פעולות",
    retention: "רשומות נשמרות שנתיים · לא ניתנות לעריכה",
    actor: (v: string) => `איש צוות: ${v}`,
    action: (v: string) => `פעולה: ${v}`,
    all: "הכול",
    today: "היום",
    week: "7 ימים",
    range: "טווח…",
    /** Not in the lab. */
    from: "מתאריך",
    /** Not in the lab. */
    to: "עד תאריך",
    target: "מזהה יעד",
    columns: { at: "זמן", actor: "איש צוות", role: "תפקיד", action: "פעולה", target: "יעד", detail: "פרטים" },
    /** Not in the lab: action filter groups (prefix of the action code). */
    groups: { "case": "תיקים", appeal: "ערעורים", review: "מדיה", user: "משתמשים", legal_hold: "עיכובים משפטיים" } as Record<string, string>,
    roles: { reviewer: "סוקר", admin: "מנהל", senior_admin: "מנהל בכיר", user: "משתמש", system: "מערכת" } as Record<string, string>,
    /** Lab labels where the lab has one; the rest are not in the lab. Unknown codes show as-is. */
    actions: {
      "review.reveal": "פתיחת תמונה",
      "review.colour": "פתיחת תמונה",
      "review.media_open": "טעינת תמונה",
      "review.decide": "הכרעה בסיווג",
      "review.prohibited": "סימון כאסור",
      "review.skip": "דילוג",
      "review.enter": "כניסה לאזור המדיה",
      "case.message_context": "הרחבת תמליל",
      "case.reveal_reporter": "חשיפת זהות מדווח",
      "case.penalty": "החלת עונש",
      "case.decide": "הכרעה בתיק",
      "case.get": "צפייה בתיק",
      "case.take": "לקיחת תיק",
      "case.release": "שחרור תיק",
      "cases.list": "רשימת התיקים",
      "appeal.decide": "הכרעה בערעור",
      "legal_hold.set": "עיכוב משפטי",
      "legal_hold.release": "שחרור עיכוב משפטי",
      "authority_report.record": "תיעוד דיווח לרשויות",
      "user.get": "צפייה במשתמש",
      "user.search": "חיפוש משתמש",
      "audit.list": "צפייה ביומן",
      "penalty.appeal": "ערעור של משתמש",
      "settings.update": "שינוי הגדרה",
      /** Not in the lab (8b settings and staff). */
      "config.get": "צפייה בהגדרות",
      "sla_pause.list": "צפייה בחלונות השהיה",
      "staff.list": "צפייה באנשי הצוות",
      "staff.invite": "הזמנת איש צוות",
      "staff.role": "שינוי תפקיד",
      "staff.deactivate": "השבתת איש צוות",
      "staff.reactivate": "הפעלה מחדש של איש צוות",
    } as Record<string, string>,
    targets: {
      "case": "תיק",
      review_task: "משימה",
      media_item: "מדיה",
      user: "משתמש",
      legal_hold: "עיכוב",
      moderation_action: "החלטה",
      /** Not in the lab (8b). */
      staff: "איש צוות",
      sla_pause: "חלון השהיה",
    } as Record<string, string>,
    detail: {
      reveal: "חשיפה",
      colour: "צבע",
      messages: (n: number) => `${n} הודעות`,
      reason: "נימוק",
    },
    entry: { at: "זמן", actor: "איש צוות", setting: "הגדרה", target: "יעד", reason: "נימוק", close: "סגירה" },
    /** Not in the lab. */
    more: "רשומות קודמות",
    /** Not in the lab. */
    empty: "אין רשומות בטווח הזה",
  },
  /** Not in the lab: why an action was refused (AdminErrorCode). */
  errors: {
    forbidden: "אין לך הרשאה לפעולה הזו.",
    needs_take: "הנעילה שלך על התיק פגה. אפשר לקחת אותו מחדש.",
    needs_senior: "הפעולה דורשת מנהל בכיר.",
    needs_reason: "צריך לכתוב נימוק.",
    invalid: "השרת דחה את הפרטים. בדוק ונסה שוב.",
    taken_by_other: "מנהל אחר לקח את התיק. הנתונים נטענו מחדש.",
    resolved: "התיק כבר טופל. הנתונים נטענו מחדש.",
    not_found: "התיק לא נמצא.",
    stale: "התיק השתנה בינתיים. הנתונים נטענו מחדש; בדוק ונסה שוב.",
    network: "הפעולה לא הצליחה. נסה שוב.",
  } satisfies Record<AdminErrorCode, string>,
  time: {
    today: "היום",
    yesterday: "אתמול",
    /** Not in the lab. */
    days: (n: number) => `${n} ימים`,
  },
  /** Lab aCasePattern (fork 21) and its aCases row. */
  pattern: {
    banner: "התיק נפתח כי משתמש עבר סף שהוגדר. שום פעולה לא ננקטה נגד אף אחד באופן אוטומטי.",
    filed: (days: number) => `דיווחים שהגיש · ${days} יום`,
    dismissed: "נדחו",
    threshold: (v: string) => `הסף: ${v}`,
    users: "משתמשים שדווחו",
    topUser: (n: number) => `${n} מהדיווחים על אותו משתמש`,
    upheld: "הוכרעו כמוצדקים",
    columns: { date: "תאריך", whom: "על מי", category: "קטגוריה", outcome: "תוצאה" },
    outcomes: {
      dismissed: "נדחה",
      dismissed_no_women: "נדחה · התמונה ללא נשים",
      /** Not in the lab. */
      false_report: "דיווח כוזב",
      upheld_removed: "אושר · הוסר",
      /** Not in the lab. */
      upheld: "אושר",
      /** Not in the lab. */
      pending: "ממתין להכרעה",
      unknown: "—",
    } satisfies Record<ReportOutcome, string>,
    /** Not in the lab: undecided reports are counted, never listed. */
    pending: (n: number) => (n === 1 ? "דיווח אחד ממתין להכרעה" : `${n} דיווחים ממתינים להכרעה`),
    /** Lab aCases: "23 דיווחים ב-30 יום · 91% נדחו". */
    summary: (n: number, days: number, pct: number | null) => `${n} דיווחים ב-${days} יום${pct === null ? "" : ` · ${pct}% נדחו`}`,
    warn: "אזהרה",
    falseCase: "פתיחת תיק דיווח כוזב",
  },
} as const;

/** Lab LANE / KIND colours (data, not copy). */
export const CASE_LANE_STYLE = {
  urgent: { c: "#C53030", bg: "#FBEAEA" },
  images: { c: "#157C8A", bg: "#DBF4F8" },
  standard: { c: "#2E3A8C", bg: "#E5E8F7" },
  appeals: { c: "#7C6A9C", bg: "#EFEBF6" },
  patterns: { c: "#B7791F", bg: "#FBF3E2" },
} as const;

export const KIND_STYLE = {
  report: { c: "#2E3A8C", bg: "#E5E8F7", icon: "flag" },
  prohibited_media: { c: "#C53030", bg: "#FBEAEA", icon: "ban" },
  abuse_pattern: { c: "#B7791F", bg: "#FBF3E2", icon: "alert" },
  penalty_appeal: { c: "#7C6A9C", bg: "#EFEBF6", icon: "gavel" },
} as const;

export const STATUS_STYLE = {
  none: { c: "#2F855A", bg: "#EAF5EF" },
  suspended: { c: "#B7791F", bg: "#FBF3E2", icon: "clock" },
  banned: { c: "#C53030", bg: "#FBEAEA", icon: "ban" },
} as const;

/** 8b dashboards (lab aDashboard, aReviewers, aClassifier). */
export const dashCopy = {
  range: { 1: "היום", 7: "7 ימים", 30: "30 יום" },
  weekdays: ["א", "ב", "ג", "ד", "ה", "ו", "ש"],
  /** Durations: "48 שנ׳", "2.4 שנ׳", "1 ש׳ 12 דק׳". */
  sec: (s: string) => `${s} שנ׳`,
  min: (m: number) => `${m} דק׳`,
  hours: (h: number) => `${h} ש׳`,
  ops: {
    title: "לוח בקרה",
    urgentLate: "דחוף באיחור",
    urgentRisk: (n: number) => `ו-${n} בסיכון`,
    images: "תמונות בתור",
    avgWait: (d: string) => `ממוצע המתנה ${d}`,
    standard: "תיקים רגילים",
    appeals: "ערעורים ממתינים",
    needsSenior: (n: number) => `${n} דורש מנהל בכיר`,
    stuck: "משימות תקועות",
    lag: "פיגור המסווג",
    lagNote: "זמן עד סיווג, חציון",
    intake: (range: string) => `פריטים שנכנסו לפי נתיב · ${range}`,
    sla: (range: string) => `עמידה ביעדי טיפול · ${range}`,
    /** The lab's default SLA windows (moderation_config; the settings screen edits them). */
    slaRow: { urgent: "דחוף · שעה", images: "תמונות · 4 שעות", standard: "רגיל · 24 שעות", appeals: "ערעורים · 72 שעות" },
    users: "משתמשים",
    today: { signups: "הצטרפו היום", posts: "פוסטים היום", reports: "דיווחים היום" },
    /** Not in the lab: the same tiles over 7 or 30 days. */
    range: {
      signups: (r: string) => `הצטרפו · ${r}`,
      posts: (r: string) => `פוסטים · ${r}`,
      reports: (r: string) => `דיווחים · ${r}`,
    },
    cost: "עלות מסווג החודש (הערכה)",
    /** Not in the lab (lab: "Haiku 5.5 + הסלמה"): the calls the estimate counts, and those without a price. */
    costNote: (calls: string, escalations: string) => `${calls} סיווגים + ${escalations} הסלמות`,
    costUnpriced: (n: string) => `${n} קריאות בלי מחיר לא נספרו`,
  },
  reviewers: {
    title: "צוות הסיווג",
    columns: ["סוקר", "שעות פעילות", "החלטות", "משימות לשעה", "דילוגים", "הסכמה עם ה-AI", "שונו בערעור", "סומנו כאסורים"],
    note: "הסכמה עם ה-AI נמדדת רק במצב שבו הסוקר מחליט בלי לראות את תשובת ה-AI. מצב נוכחי: ",
    modes: { blind: "עיוור", blind_then_feedback: "עיוור + משוב אחרי ההחלטה", shown: "מוצג" },
    /** Not in the lab. */
    empty: "אין עדיין סוקרים או פעילות בטווח הזה.",
  },
  classifier: {
    title: "מסווג ה-AI",
    classified: "תמונות שסווגו",
    escalated: "הוסלמו ל-Sonnet",
    human: "נשלחו לבדיקה אנושית",
    dedupe: "עותקים זהים (dedupe)",
    latency: "זמן סיווג חציוני",
    groupColumns: ["קבוצה", "רמה 0", "רמה 1–2", "לא בטוח", "רמה 3"],
    refusals: "סירובים",
    logColumns: ["זמן", "מדיה", "מודל", "תשובה", "ביטחון", "תוצאה", "זמן"],
    answer: {
      all0: "הכול 0",
      uncertain: "לא בטוח",
      refused: "סירוב",
      copyOf: (id: string) => `עותק של ${id}`,
      /** Not in the lab. */
      unsupported: "סוג קובץ לא נתמך",
    },
    /** "מסונן": a level above 0 somewhere. "הוסר" is not in the lab. */
    outcome: { filtered: "מסונן", general: "כללי", review: "לבדיקה", removed: "הוסר" },
    /** Not in the lab. */
    logEmpty: "אין סיווגים בתקופת השמירה (90 יום).",
  },
} as const;

/**
 * Settings and staff (8b): lab aSettings, aSettingConfirm, aStaff, aInvite.
 * The lab draws only the classification tab and the invite result; the other
 * tabs, the SLA pause list, the invite form and the role / deactivate dialogs
 * are marked "Not in the lab".
 */
export const settingsCopy = {
  title: "הגדרות",
  seniorOnly: "עריכה למנהלים בכירים בלבד",
  tabs: {
    pipeline: "סיווג",
    review: "בדיקה",
    sla: "יעדי טיפול",
    ladder: "סולם עבירות",
    abuse: "דפוסים",
    retention: "שמירת מידע",
  },
  band: {
    label: "ספי ביטחון",
    sub: "מתחת לסף התחתון: אישור אוטומטי. מעל העליון: סימון אוטומטי. ביניהם: בדיקה אנושית.",
    approve: (v: string) => `אישור אוטומטי < ${v}`,
    human: "בדיקה אנושית",
    flag: (v: string) => `סימון אוטומטי ≥ ${v}`,
  },
  /** [label, sub]; the confirm dialog names a key by its label. */
  keys: {
    /** Not in the lab (the lab's confirm shows only high_min). */
    low_max: ["סף אישור אוטומטי", ""],
    high_min: ["סף סימון אוטומטי", ""],
    model_id: ["מודל ראשי", "מסווג כל תמונה"],
    escalation_model_id: ["מודל הסלמה", "לתשובות לא בטוחות לפני אדם"],
    ai_answer_mode: ["תשובת ה-AI לסוקרים", "מה הסוקר רואה בזמן ההחלטה"],
    batch_size: ["גודל אצווה", "משימות לכל הרצה של המסווג"],
    // Not in the lab, from here on.
    claim_minutes: ["זמן נעילת משימה", "דקות שמשימה נשארת אצל הסוקר שלקח אותה"],
    case_lock_minutes: ["זמן נעילת תיק", "דקות שתיק נשאר אצל המנהל שלקח אותו"],
    sla_urgent_minutes: ["דחוף", "דקות עבודה עד היעד"],
    sla_images_minutes: ["תמונות", "דקות עבודה עד היעד"],
    sla_standard_minutes: ["רגיל", "דקות עבודה עד היעד"],
    sla_appeals_minutes: ["ערעורים", "דקות עבודה עד היעד"],
    sla_at_risk_ratio: ["סף ״בסיכון״", "חלק מזמן היעד שאחריו פריט מסומן בסיכון"],
    strike_days: ["תוקף נקודת עבירה", "ימים עד שנקודה פגה"],
    ladder: ["סולם העונשים", "העונש לפי מספר הנקודות הפעילות"],
    removed_media_hold_days: ["שמירת מדיה שהוסרה", "ימים עד מחיקה, כשאין עיכוב משפטי"],
    audit_retention_days: ["שמירת יומן הפעולות", "ימים (ממתין לאישור משפטי)"],
    price_per_1k: ["מחירון להערכת עלות", ""],
    abuse_window_days: ["חלון הבדיקה", "ימים אחורה שבהם נספרים האותות"],
    abuse_reports_filed_min: ["מינימום דיווחים", "דיווחים שמשתמש הגיש בחלון, לפני שנבדק אחוז הדחייה"],
    abuse_dismissed_ratio_min: ["סף דיווחים שנדחו", "חלק מהדיווחים שנדחו שמעליו נפתח תיק דפוס"],
    abuse_decided_min: ["מינימום דיווחים שהוכרעו", "דיווחים שכבר הוכרעו, לפני שאחוז הדחייה נחשב"],
    abuse_message_requests_min: ["בקשות הודעה", "בקשות הודעה שנדחו בחלון. ריק = כבוי עד שההודעות יעלו"],
  } as Record<string, readonly [string, string]>,
  modes: { blind: "עיוור", blind_then_feedback: "עיוור + משוב", shown: "מוצג" },
  /** Not in the lab. */
  ladderStep: (n: number) => `נקודה ${n}`,
  /** Not in the lab: an empty escalation model. */
  off: "כבוי",
  changed: (day: string, name: string) => `שונה ${day} ע״י ${name}`,
  regionBlur: { title: "טשטוש אזורי · כבוי.", body: "ממתין להחלטת מוצר (שאלות פתוחות ב-backlog §K). אין מתג בקונסולה עד שתתקבל החלטה." },
  /** "יש שינוי אחד שלא נשמר" is the lab's; the plural is not. */
  pending: (n: number) => (n === 1 ? "יש שינוי אחד שלא נשמר" : `יש ${n} שינויים שלא נשמרו`),
  cancel: "ביטול",
  saveOpen: "שמירה…",
  confirm: {
    title: "שמירת שינוי",
    reason: "נימוק (חובה)",
    save: "שמירה",
    note: {
      pipeline: "השינוי חל על תמונות חדשות בלבד. תמונות שכבר סווגו לא ישתנו.",
      /** Not in the lab. */
      sla: "השינוי חל על פריטים חדשים בלבד. מועדי יעד שכבר נקבעו לא ישתנו.",
    } as Record<string, string>,
  },
  /** Not in the lab: the cost estimate's price list (moderation_config.price_per_1k), per model id. */
  prices: {
    title: "מחירון להערכת עלות",
    sub: "מחיר ל-1,000 לכל מודל, לחישוב הערכת העלות בלוח הבקרה. שדה ריק מסיר את המודל.",
  },
  /** Not in the lab: the abuse tab before any threshold exists. */
  abuseEmpty: "אין עדיין הגדרות דפוסים.",
  /** Not in the lab (plan §10 q7): the SLA pause calendar. */
  pauses: {
    title: "חלונות השהיה (שבת וחג)",
    sub: "שעון היעד עוצר בחלונות האלה. חל על פריטים חדשים בלבד.",
    columns: { starts: "התחלה", ends: "סיום", label: "תיאור" },
    empty: "אין חלונות השהיה קרובים.",
    add: "הוספת חלון",
    remove: "הסרה",
    label: "תיאור (לא חובה)",
    addTitle: "הוספת חלון השהיה",
    removeTitle: "הסרת חלון השהיה",
  },
  /** Not in the lab. */
  errors: {
    forbidden: "אין לך הרשאה לפעולה הזו.",
    self: "אי אפשר לשנות את החשבון שלך.",
    last_senior: "חייב להישאר לפחות מנהל בכיר פעיל אחד.",
    deactivated: "החשבון כבר הושבת.",
    already_active: "החשבון כבר פעיל.",
    locked: "ההגדרה הזו נעולה.",
    unchanged: "הערך לא השתנה.",
    needs_reason: "צריך לכתוב נימוק.",
    invalid: "השרת דחה את הערך. בדוק את הטווח ונסה שוב.",
    not_found: "הפריט לא נמצא. הנתונים נטענו מחדש.",
    not_eligible: "הכתובת הזו שייכת לחשבון של משתמש באפליקציה, ואי אפשר להפוך אותו לאיש צוות.",
    senior_account: "זה חשבון של מנהל בכיר קיים. מהקונסולה אי אפשר להנפיק לו קישור.",
    network: "הפעולה לא הצליחה. נסה שוב.",
  } satisfies Record<SettingsErrorCode, string>,
} as const;

export const staffCopy = {
  title: "אנשי צוות",
  invite: "הזמנת איש צוות",
  columns: { name: "שם", email: "אימייל", role: "תפקיד", mfa: "אימות דו-שלבי", lastSeen: "כניסה אחרונה", state: "מצב" },
  mfaOn: "פעיל",
  mfaOff: "טרם הוגדר",
  state: { active: "פעיל", invited: "הוזמן", inactive: "הושבת" },
  /** "הפעלה מחדש" is not in the lab. */
  actions: { role: "תפקיד", deactivate: "השבתה", reactivate: "הפעלה מחדש" },
  form: {
    name: "שם לתצוגה",
    role: "תפקיד",
    email: "אימייל עבודה",
    /** Not in the lab. */
    submit: "יצירת קישור",
  },
  result: {
    invite: "ההזמנה נוצרה. העבר את הקישור לאיש הצוות בערוץ מאובטח.",
    /** Not in the lab. */
    recovery: "איש הצוות לא השלים את ההרשמה. זה קישור חדש להגדרת סיסמה; העבר אותו בערוץ מאובטח.",
    /** Not in the lab. */
    active: "לחשבון הזה כבר יש סיסמה ואימות דו-שלבי. אין צורך בקישור.",
    /** Not in the lab. */
    inactive: "החשבון הזה הושבת. לא נוצר קישור.",
  },
  copy: "העתקה",
  /** Not in the lab. */
  copied: "הועתק",
  /** Not in the lab as written: the lab says 24 hours; Supabase's invite link lasts 1 hour (Auth OTP expiry default). */
  hint: "הקישור חד-פעמי ותקף שעה אחת. אנחנו לא שולחים מייל. בכניסה הראשונה איש הצוות יגדיר סיסמה ואימות דו-שלבי.",
  done: "סיום",
  /** Not in the lab. */
  roleDialog: { title: "שינוי תפקיד", save: "שמירה" },
  /** Not in the lab. */
  deactivateDialog: {
    title: "השבתת איש צוות",
    body: (name: string) => `${name} יאבד את הגישה לקונסולה מיד. משימות ותיקים שבידיו יחזרו לתור.`,
    confirm: "השבתה",
  },
  /** Not in the lab. */
  reactivateDialog: {
    title: "הפעלה מחדש של איש צוות",
    body: (name: string) => `${name} יקבל שוב גישה לקונסולה, באותו תפקיד ועם אותו אימות דו-שלבי.`,
    confirm: "הפעלה מחדש",
  },
} as const;
