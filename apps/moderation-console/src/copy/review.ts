/**
 * Review-area copy (ADR 0007), verbatim from the locked lab
 * (docs/design/phase-8-admin/admin-lab.html) unless marked "Not in the lab",
 * which Eli signs off before ship.
 */
import type { CommentOn, ContentGroup, ContextKind, ReviewReason } from "@safeplace/visibility-policy";

const min = (n: number) => `${n} דק׳`;
const hours = (n: number) => `${n} ש׳`;

export const reviewCopy = {
  queueTitle: "משימות סיווג",
  lockNote: "משימה תפוסה ננעלת עבורך ל-10 דקות",
  lanes: { all: "הכול", urgent: "דחוף", images: "תמונות" },
  showStuck: (n: number) => `הצגת משימות תקועות (${n})`,
  mine: { lead: "יש לך משימה תפוסה:", go: "המשך למשימה" },
  columns: { lane: "נתיב", reason: "סיבה", context: "הקשר", media: "מדיה", received: "התקבלה", due: "יעד טיפול" },
  stuck: (skips: number) => `תקועה · ${skips} דילוגים`,
  row: { continue: "המשך", claim: "תפיסה", /** The lab adds the claimer's name; review_list does not return it. */ taken: "תפוסה" },
  empty: {
    heading: "אין משימות כרגע",
    body: "כל התמונות שהגיעו לבדיקה טופלו. הרשימה מתעדכנת מעצמה כשמגיעה משימה חדשה.",
  },
  /** Not in the lab: the task list failed to load. */
  queueError: {
    heading: "לא הצלחנו לטעון את המשימות",
    body: "ייתכן שהחיבור נקטע. אפשר לנסות שוב.",
  },
  time: {
    min,
    hours,
    twoHours: "שעתיים",
    /** Not in the lab (review lanes are hours long; a stuck task may wait days). */
    days: (n: number) => `${n} ימים`,
    ago: (s: string) => `לפני ${s}`,
    left: (s: string) => `נותרו ${s}`,
    late: (s: string) => `באיחור ${s}`,
    today: "היום",
    yesterday: "אתמול",
  },
  reason: {
    ai_medium_confidence: { he: "ה-AI לא בטוח", why: "ה-AI לא היה בטוח בתשובה." },
    ai_refusal: { he: "ה-AI סירב לתאר", why: "ה-AI סירב לתאר את התמונה. לפעמים זה סימן לתוכן קשה." },
    ai_prohibited_content: { he: "חשד לתוכן אסור", why: "ה-AI סימן חשד לתוכן אסור (רמה 3)." },
    classification_failed: { he: "הסיווג נכשל", why: "הסיווג האוטומטי נכשל אחרי כמה ניסיונות." },
    user_report: { he: "דיווח משתמש", why: "משתמש דיווח על התוכן." },
    ai_classification_appeal: { he: "ערעור על סיווג", why: "המעלה ערער על הסיווג של התמונה." },
    admin_request: { he: "נשלח מתיק", why: "מנהל ביקש סיווג של התמונה במסגרת תיק." },
  } satisfies Record<ReviewReason, { he: string; why: string }>,
  context: {
    public: "פוסט ציבורי",
    /** Not in the lab. */
    followers: "פוסט לעוקבים",
    group: "קבוצה",
    family: "מרחב משפחתי פרטי",
    message: "הודעה פרטית",
    profile: "תמונת פרופיל",
    /** Not in the lab: the queue list does not know the comment's post (review_get does, commentOn). */
    comment: "תגובה",
  } satisfies Record<ContextKind, string>,
  /** A comment's label by where its post lives (Eli, 2026-11-30). */
  commentOn: {
    public: "תגובה לפוסט ציבורי",
    followers: "תגובה לפוסט לעוקבים",
    group: "תגובה לפוסט בקבוצה",
    family: "תגובה בפוסט במרחב משפחתי",
  } satisfies Record<CommentOn, string>,
  /** The report categories that reach the review area (plan §3.1). */
  category: { contains_women: "תוכן הכולל נשים", dangerous_content: "תוכן מסוכן" } as Record<string, string>,
  task: {
    crumb: "משימות",
    crumbTask: "משימה",
    claimedFor: (clock: string) => `תפוסה עבורך · ${clock}`,
    lockGone: "הנעילה פגה",
    release: "שחרור",
    lockBanner: "הנעילה שלך פגה. ייתכן שסוקר אחר תפס את המשימה.",
    reclaim: "תפיסה מחדש",
    ctx: {
      postedIn: "פורסם ב",
      uploader: "המעלה",
      user: (label: string) => `משתמש ${label === "A" ? "א" : "ב"}`,
      postText: "טקסט הפוסט",
      commentText: "טקסט התגובה",
      text: "טקסט",
      noText: "אין טקסט",
      /** Not in the lab (Eli, 2026-11-30: "text hidden", not "no text"). */
      messageTextHidden: "הטקסט של הודעה פרטית מוסתר",
      category: "קטגוריה",
      reporterNote: "הערת המדווח",
      uploaderNote: "הערת המעלה",
      current: "הסיווג הנוכחי",
      afterDecision: "יוצג אחרי ההחלטה שלך",
      private: "הקשר פרטי",
    },
    ai: { title: "תשובת ה-AI", note: "מוצג לפי הגדרת מנהל בכיר", unsure: "לא בטוח" },
    decision: "החלטה",
    decisionFor: (n: number) => `החלטה לתמונה ${n}`,
    rule: "כשמתלבטים בין שתי רמות, בוחרים את המחמירה.",
    save: "שמירת ההחלטה",
    prohibited: "תוכן אסור",
    skip: "דילוג",
    imageOf: (n: number, of: number) => `תמונה ${n} מתוך ${of}`,
    veil: "התמונה מטושטשת",
    veilHint: "אפשר להחליט מהתצוגה המטושטשת כשהתשובה ברורה",
    veilHold: "לחיצה ארוכה על ״חשיפה״ מציגה אותה",
    graphic: "ייתכן שהתמונה קשה לצפייה",
    stamp: { blurred: "מטושטש", colour: "גלוי · צבע", gray: "גלוי · שחור-לבן" },
    reveal: "חשיפה",
    blur: "טשטוש",
    colour: "צבע",
    legend: "0/1/2 רמה · Tab קבוצה · Enter שמירה · S דילוג · P אסור",
    /** Not in the lab: an action failed on the network. */
    actionFailed: "הפעולה לא הצליחה. נסה שוב.",
  },
  groups: {
    sex: { he: "נשים", short: "נשים", lv: ["לא מופיעה אישה", "אישה בוגרת בלבוש צנוע", "לבוש לא צנוע או תנוחה מרמזת"], p: "עירום או מעשה מיני" },
    violence: { he: "אלימות", short: "אלימות", lv: ["אין אלימות", "נשק, ספורט קרב, תגרה קלה", "קטטה, דם, פציעה גלויה"], p: "זוועה, מוות גרפי, פגיעה עצמית" },
    religion: { he: "סמלים דתיים", short: "סמלים", lv: ["אין סמל דתי", "סמל לא-יהודי אגבי (כנסייה בקו הרקיע)", "סמל בולט, טקס, אנשי דת"], p: "עבודה זרה, תוכן מיסיונרי, לעג ליהדות" },
    addictions: { he: "התמכרויות", short: "התמכרויות", lv: ["אין", "שכרות, עישון, קנאביס", "סמים קשים, הימורים"], p: null },
  } satisfies Record<ContentGroup, { he: string; short: string; lv: readonly [string, string, string]; p: string | null }>,
  prohibitedDialog: {
    title: "סימון כתוכן אסור",
    body: "המדיה תוסר מכל מקום שבו היא מופיעה, כולל עותקים זהים, וייפתח תיק למנהל לגבי המעלה. המעלה יכול לערער, והערעור ייבדק על ידי סוקר אחר.",
    option: (group: string) => `${group} · רמה 3`,
    cancel: "ביטול",
    confirm: "סימון כאסור",
  },
  skipDialog: {
    title: "דילוג על המשימה",
    body: "המשימה תחזור לרשימה עבור סוקר אחר ולא תוצג לך שוב.",
    reasons: {
      need_other_opinion: { t: "צריך דעה נוספת", d: "לא בטוח בהחלטה גם אחרי הכלל המחמיר" },
      personal_conflict: { t: "ניגוד עניינים אישי", d: "למשל, אני מכיר את ההקשר או את המעלה" },
      cannot_view: { t: "לא מסוגל לצפות בתמונה הזו", d: "" },
    },
    cancel: "ביטול",
    confirm: "דילוג",
  },
  feedback: {
    title: "ההחלטה נשמרה",
    cols: { group: "קבוצה", mine: "ההחלטה שלך", ai: "ה-AI" },
    copies: (n: number) => `ההחלטה הוחלה גם על ${n} עותקים זהים של התמונה.`,
    next: (s: number) => `המשימה הבאה בעוד ${s} שניות`,
    back: "חזרה לרשימה עכשיו",
  },
  error: {
    heading: "לא הצלחנו לטעון את המשימה",
    body: "ייתכן שהחיבור נקטע, או שהמשימה כבר הוכרעה על ידי סוקר אחר.",
    retry: "ניסיון נוסף",
    back: "חזרה לרשימה",
  },
  historyTitle: "ההיסטוריה שלי",
  history: {
    range: { 7: "7 ימים", 30: "30 יום" },
    tiles: { decisions: "החלטות", skips: "דילוגים", prohibited: "סומנו כאסורים", changed: "שונו בערעור" },
    inLast: (d: number) => `ב-${d} הימים האחרונים`,
    columns: { at: "זמן", reason: "סיבה", context: "הקשר", decision: "ההחלטה שלך", state: "מצב" },
    prohibited: (group: string) => `תוכן אסור · ${group}`,
    skipped: (reason: string) => `דילוג · ${reason}`,
    appeal: { pending: "ערעור ממתין", changed: "שונה בערעור" },
    /** Not in the lab. */
    empty: { heading: "אין עדיין החלטות בטווח הזה", body: "החלטות ודילוגים שלך יופיעו כאן." },
  },
  enter: {
    title: "מעבר לאזור המדיה",
    body: "האזור הזה מציג תמונות שה-AI או משתמשים סימנו לבדיקה. חלקן עלולות להיות לא צנועות או קשות לצפייה. התמונות מוצגות מטושטשות עד שתבחר לחשוף אותן, וכל פתיחה נרשמת ביומן.",
    ack: "הבנתי, ואני מבקש להיכנס לאזור המדיה",
    back: "חזרה",
    confirm: "כניסה לאזור המדיה",
  },
} as const;

/** Lab LANE colours (data, not copy). */
export const LANE_STYLE = {
  urgent: { c: "#C53030", bg: "#FBEAEA" },
  images: { c: "#157C8A", bg: "#DBF4F8" },
} as const;

export const APPEAL_STYLE = {
  pending: { c: "#7C6A9C", bg: "#EFEBF6" },
  changed: { c: "#B7791F", bg: "#FBF3E2" },
} as const;
