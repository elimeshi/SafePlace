/**
 * Shell copy (ADR 0007): side rail, top bar, area banners. Verbatim from the
 * locked lab (docs/design/phase-8-admin/admin-lab.html) unless marked
 * "Not in the lab", which Eli signs off before ship.
 */
import type { StaffRole } from "@safeplace/visibility-policy";

export const shellCopy = {
  area: { review: "סיווג מדיה", admin: "ניהול" },
  nav: {
    tasks: "משימות",
    history: "ההיסטוריה שלי",
    rubric: "מדריך הסיווג",
    dash: "לוח בקרה",
    cases: "תיקים",
    users: "משתמשים",
    audit: "יומן פעולות",
    reviewers: "צוות הסיווג",
    classifier: "מסווג ה-AI",
    settings: "הגדרות",
    staff: "אנשי צוות",
  },
  role: { reviewer: "סוקר", admin: "מנהל", senior_admin: "מנהל בכיר" } satisfies Record<StaffRole, string>,
  toReview: "מעבר לאזור המדיה",
  backToAdmin: "חזרה לניהול",
  adminInReviewBanner: "אתה באזור המדיה. התמונות כאן עלולות להיות לא ראויות. כל פתיחה של תמונה נרשמת ביומן.",
  adminInReviewExit: "יציאה לניהול",
  search: "חיפוש משתמש לפי שם, מזהה או מזהה תוכן",
  /** Not in the lab: accessible name of the rail's sign-out icon and the rail itself. */
  signOut: "יציאה",
  navLabel: "ניווט ראשי",
  noAccess: {
    title: "אין גישה",
    heading: "אין לך גישה לאזור הזה",
    body: "החשבון שלך מוגדר כסוקר. אזור הניהול פתוח למנהלים בלבד.",
    back: "חזרה למשימות",
  },
  /** Not in the lab: stand-in body for screens built in later tasks (8a) or milestone 8b. */
  placeholder: {
    heading: "המסך הזה עוד לא מוכן",
    body: "הוא ייבנה בשלב הבא של הקונסולה.",
  },
} as const;
