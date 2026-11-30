/**
 * Hebrew copy of the personal area, people lists, saved posts, the public
 * profile, About, report-user and block (ADR 0007). Verbatim from
 * docs/plans/phase-5a-personal-area.md §9 and personal-lab.html (accepted by
 * Eli 2026-11-28). Masculine generic. Items marked NOT-IN-LAB are not drawn in
 * the lab and need Eli's OK before they ship. Kept free of @safeplace/ui imports
 * so the pure model (and its tests) never load react-native.
 */
export const profileCopy = {
  me: {
    title: "אזור אישי",
    viewPublic: "צפייה בפרופיל הציבורי שלי",
    inbox: "תיבת דואר",
    familySpaces: "מרחבים משפחתיים",
    saved: "פוסטים שמורים",
    myGroups: "הקבוצות שלי",
    people: "אנשים",
    following: "אנשים שאני עוקב אחריהם",
    followers: "העוקבים שלי",
    settings: "הגדרות",
  },
  people: {
    note: "רק אתה רואה את הרשימה הזו.",
    unfollow: "הסרת מעקב",
    emptyFollowing: {
      title: "עדיין אינך עוקב אחרי אף אחד",
      message: "כשתעקוב אחרי אנשים, הם יופיעו כאן. רק אתה רואה את הרשימה הזו.",
    },
    /** NOT-IN-LAB: the lab draws only the empty following list. */
    emptyFollowers: {
      title: "עדיין אין לך עוקבים",
      message: "כשאנשים יעקבו אחריך, הם יופיעו כאן. רק אתה רואה את הרשימה הזו.",
    },
  },
  saved: {
    empty: {
      title: "עדיין לא שמרת פוסטים",
      message: "אפשר לשמור פוסט מתפריט שלוש הנקודות שלו, והוא יחכה לך כאן.",
    },
  },
  /** NOT-IN-LAB: a list (people, saved) that failed to load; wording follows the lab's profileError. */
  listError: {
    title: "לא הצלחנו לטעון את הרשימה",
    message: "כדאי לבדוק את החיבור ולנסות שוב.",
    action: "נסה שוב",
  },
  profile: {
    emptyPosts: {
      title: "עדיין אין כאן פוסטים",
      message: (firstName: string) => `כש${firstName} יפרסם, הפוסטים שלו יופיעו כאן.`,
      /** NOT-IN-LAB: your own profile with no posts. */
      ownMessage: "כשתפרסם, הפוסטים שלך יופיעו כאן.",
    },
    /** Plan §9 (no lab screen): the grid tab with no viewable media. */
    emptyGrid: "אין עדיין תמונות להצגה",
    unavailable: {
      title: "משתמש זה אינו זמין",
      message: "אי אפשר להציג את הפרופיל הזה.",
    },
    error: {
      title: "לא הצלחנו לטעון את הפרופיל",
      message: "כדאי לבדוק את החיבור ולנסות שוב.",
      action: "נסה שוב",
    },
    moreA11y: "אפשרויות נוספות",
    backA11y: "חזרה",
  },
  about: {
    title: "אודות",
    memberSince: (monthYear: string) => `חבר מאז ${monthYear}`,
    months: ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"],
  },
  profileMenu: {
    reportUser: "דיווח על המשתמש",
  },
  reportUser: {
    title: "דיווח על המשתמש",
    subtitle: (name: string) => `מה הבעיה בחשבון הזה? הדיווח יועבר לבדיקה של צוות Safe·Place, ו${name} לא יידע מי דיווח.`,
    /** 07 §3.3's six categories in REPORT_CATEGORY_ORDER, the first worded for an account. */
    categories: ["תוכן הכולל נשים (כולל תמונת הפרופיל)", "הטרדה / איומים", "תוכן מסוכן", "ספאם / פרסומי", "מידע שגוי", "אחר"],
  },
  /** 07 §7.3, verbatim. */
  block: {
    /** = sheetCopy.block.row (the menu row). */
    title: (name: string) => `חסימת ${name}`,
    body: (name: string) => `אתה עומד לחסום את ${name}. אחרי החסימה, אף אחד מכם לא יראה את התוכן של השני.`,
    confirm: "חסימה",
    cancel: "ביטול",
    toast: (name: string) => `${name} נחסם`,
  },
  /** NOT-IN-LAB: a follow / block / unfollow write that failed. */
  failed: "הפעולה לא הושלמה. נסה שוב.",
} as const;
