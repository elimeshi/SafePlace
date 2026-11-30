/**
 * Hebrew copy for the account-restriction surfaces (Phase 8 plan §5.2; lab
 * docs/design/phase-8-admin/admin-lab.html mBanner, mBlockedSheet, mAppealSent,
 * mBanned, mRemovedMedia). Eli's drafts, verbatim from the lab; user-facing
 * product copy that Eli signs off. Items marked NOT-IN-LAB are not drawn in the
 * lab and need his OK before they ship. Masculine generic.
 */
export const restrictionCopy = {
  banner: {
    /** "…עד {יום ראשון, 16.11} בשעה {14:30}" */
    title: (day: string, time: string) => `החשבון שלך מוגבל עד ${day} בשעה ${time}`,
    body: "בינתיים אי אפשר לפרסם, להגיב או לשלוח הודעות.",
    details: "פרטים",
  },
  sheet: {
    title: "החשבון מוגבל זמנית",
  },
  rows: {
    reason: "הסיבה",
    because: "בגלל",
    until: "עד",
    allowed: "אפשר",
    since: "מתאריך",
    allowedValue: "לצפות, לסמן אהבתי, לשמור, לעקוב ולדווח",
  },
  /** The "because" line: which of the user's own content triggered the action. */
  contentRef: {
    comment: (date: string) => `תגובה שכתבת ב-${date}`,
    message: (date: string) => `הודעה ששלחת ב-${date}`,
    /** NOT-IN-LAB */
    post: (date: string) => `פוסט שפרסמת ב-${date}`,
    /** NOT-IN-LAB (plan §5.2 "image in post from {date}") */
    postMedia: (date: string) => `תמונה בפוסט מ-${date}`,
    /** NOT-IN-LAB */
    commentMedia: (date: string) => `תמונה בתגובה מ-${date}`,
    /** NOT-IN-LAB */
    messageMedia: (date: string) => `תמונה בהודעה מ-${date}`,
    /** NOT-IN-LAB */
    profilePhoto: (date: string) => `תמונת פרופיל מ-${date}`,
  },
  appeal: {
    label: "חושב שזו טעות?",
    placeholder: "ספר לנו למה ההחלטה שגויה",
    submit: "שליחת ערעור",
    /** NOT-IN-LAB: the appeal could not be sent. */
    failed: "הערעור לא נשלח. נסה שוב.",
  },
  appealSent: {
    title: "הערעור התקבל",
    message: "צוות Safe·Place יבדוק אותו בהקדם. ההגבלה נשארת בתוקף עד להחלטה.",
    close: "סגירה",
  },
  /** NOT-IN-LAB: the appeal was decided and the penalty stands (one appeal per action). */
  appealUpheld: "הערעור נבדק וההחלטה נשארה בתוקף.",
  banned: {
    title: "החשבון נחסם",
    message: "החשבון שלך נחסם לצמיתות בעקבות הפרה של כללי הקהילה. הפרופיל והתוכן שלך אינם מוצגים לאחרים.",
    signOut: "יציאה מהחשבון",
  },
  /** The uploader's own removed media (lab mRemovedMedia; §10 q3: no appeal button). */
  removedMedia: {
    title: "המדיה הוסרה",
    message: "המדיה בפוסט הזה הוסרה כי היא מפרה את כללי הקהילה.",
  },
  /** Sunday-first, Date#getDay order. */
  weekdays: ["יום ראשון", "יום שני", "יום שלישי", "יום רביעי", "יום חמישי", "יום שישי", "שבת"],
  /**
   * Rule names (moderation.rules.name_he, §10 q4): the app cannot read the
   * staff-only rules table, so the phone keeps its own copy keyed by rule_key.
   */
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
  /** NOT-IN-LAB: an unknown rule key (a rule added after this build). */
  ruleFallback: "הפרה של כללי הקהילה",
} as const;
