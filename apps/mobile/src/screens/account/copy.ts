/**
 * Edit profile, avatar, settings shell, privacy, block list and sign-out copy
 * (ADR 0007). Verbatim from docs/plans/phase-5a-personal-area.md §9 and
 * personal-lab.html (accepted by Eli 2026-11-28). Entries tagged "derived" are
 * not in the lab and are flagged for Eli. Masculine generic.
 */
export const accountCopy = {
  backA11y: "חזרה",
  save: "שמירה",
  edit: {
    title: "עריכת פרופיל",
    changePhoto: "שינוי תמונה",
    nameLabel: "שם",
    nameHint: "2–30 תווים",
    bioLabel: "ביו",
    bioHint: 'שתי השורות הראשונות מוצגות בפרופיל, והכול בעמוד "אודות".',
    saveError: "השמירה לא הצליחה. כדאי לבדוק את החיבור ולנסות שוב.",
    /** derived: an avatar action (upload / preset / remove / appeal) failed; the lab draws only the save failure. */
    avatarError: "הפעולה לא הצליחה. כדאי לבדוק את החיבור ולנסות שוב.",
    /** derived: the screen could not load the profile. */
    loadError: { title: "לא הצלחנו לטעון את הפרופיל", message: "ייתכן שאין חיבור לאינטרנט כרגע. נסה שוב בעוד רגע.", action: "נסה שוב" },
  },
  avatar: {
    sheetTitle: "תמונת פרופיל",
    upload: "העלאת תמונה",
    uploadHint: "גם תמונת הפרופיל עוברת את סינון התוכן, כמו כל מדיה",
    gallery: "בחירה מהגלריה",
    remove: "הסרת התמונה",
    removeHint: "תוצג האות הראשונה של שמך",
    processing: "התמונה בעיבוד. בינתיים אחרים רואים את האות הראשונה של שמך.",
    review: "התמונה בבדיקה. בינתיים אחרים רואים את האות הראשונה של שמך.",
    /** The avatar variant of CONTENT_NOTICE_HE.title (plan §9). */
    notice:
      "זוהה בתמונת הפרופיל שהעלית תוכן שמשתמשים רבים ברשת בחרו שלא לראות. עליך לדעת שבעקבות זאת חלק מהמשתמשים יראו במקומה את האות הראשונה של שמך.",
    galleryTitle: "גלריית אווטרים",
    galleryIntro: "בחר עיצוב. האות הראשונה של שמך תופיע עליו.",
    /** derived: preset accessibility label. */
    presetA11y: (n: number) => `עיצוב ${n}`,
  },
  settings: {
    title: "הגדרות",
    account: "חשבון",
    accountHint: "שם, תמונה וביו",
    privacy: "פרטיות",
    privacyHint: "חשיפה, מעקב, חסימות",
    filter: "סינון תוכן",
    filterHint: "מה מוצג לך",
    notifications: "התראות",
    feed: "העדפות פיד",
    danger: "אזור מסוכן",
    signOut: "התנתקות",
  },
  account: {
    title: "חשבון",
    profile: "שם, תמונה וביו",
    email: "אימייל",
    password: "סיסמה",
    gender: "מגדר",
  },
  privacy: {
    title: "פרטיות",
    exposure: "חשיפת פוסטים כברירת מחדל",
    exposurePublic: "ציבורי",
    exposureFollowers: "עוקבים בלבד",
    exposureGroups: "קבוצות בלבד",
    exposureHint: "כל פוסט חדש יתחיל מהבחירה הזו. אפשר לשנות בכל פוסט בנפרד.",
    follow: "מי יכול לעקוב אחריי",
    followEveryone: "כולם",
    followApproval: "רק באישור",
    discover: "מי יכול למצוא אותי",
    discoverEveryone: "כולם",
    discoverFollowers: "רק העוקבים שלי",
    discoverNobody: "אף אחד",
    discoverHint: "משפיע על הצעות למעקב, ובהמשך גם על החיפוש.",
    blocked: "רשימת חסומים",
    activity: "הצגת פעילות",
    /** derived: a privacy write failed (toast). */
    saveError: "השינוי לא נשמר. נסה שוב.",
  },
  blocked: {
    title: "רשימת חסומים",
    note: "אתם לא רואים זה את התוכן של זה. ביטול חסימה לא מחזיר מעקב קודם.",
    since: (dayMonth: string) => `נחסם ב-${dayMonth}`,
    unblock: "ביטול חסימה",
    emptyTitle: "לא חסמת אף אחד",
    emptyMessage: "אפשר לחסום משתמש מתפריט שלוש הנקודות בפוסט, בתגובה או בפרופיל שלו.",
    confirmTitle: (name: string) => `לבטל את החסימה של ${name}?`,
    confirmBody: "תוכלו שוב לראות זה את התוכן של זה. המעקב הקודם לא יחזור.",
    keep: "השארת החסימה",
    /** derived: load / unblock failures. */
    loadError: { title: "לא הצלחנו לטעון את הרשימה", message: "ייתכן שאין חיבור לאינטרנט כרגע. נסה שוב בעוד רגע.", action: "נסה שוב" },
    unblockError: "ביטול החסימה לא הצליח. נסה שוב.",
  },
  signOut: {
    title: "להתנתק מ-Safe·Place במכשיר הזה?",
    body: "ההגדרות והתוכן שלך נשמרים. אפשר להיכנס שוב בכל עת.",
    confirm: "התנתקות",
    cancel: "ביטול",
    /** derived */
    error: "ההתנתקות לא הצליחה. נסה שוב.",
  },
} as const;
