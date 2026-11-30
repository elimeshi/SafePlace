/**
 * Hebrew default copy for the Phase 5a pieces (ADR 0007: every string is a
 * prop default). Verbatim from docs/plans/phase-5a-personal-area.md §9 and
 * personal-lab.html (accepted by Eli 2026-11-28). Masculine generic.
 */
export const personalCopy = {
  soon: "בקרוב",
  topBar: { back: "חזרה", more: "אפשרויות נוספות" },
  profile: {
    followers: "עוקבים",
    following: "נעקבים",
    groups: "קבוצות",
    follow: "מעקב",
    followingState: "במעקב",
    about: "אודות",
    edit: "עריכת פרופיל",
    newPost: "פוסט",
    /** Invisible accessibility label of the greyed message button (not in the lab; 05 §2.1 "send message"). */
    messageA11y: "שליחת הודעה",
  },
  tabs: {
    posts: "פוסטים",
    grid: "תמונות",
  },
  filter: {
    levelNames: ["מוסתר", "חלקי", "מורחב"],
    /** One line per group and level (0–2); the group titles are shared-types CONTENT_GROUP_LABELS_HE. */
    descriptions: {
      sex: ["לא יוצגו לך תמונות שמופיעות בהן נשים.", "יוצגו לך נשים בלבוש צנוע בלבד.", "יוצגו לך גם נשים בלבוש שאינו צנוע."],
      violence: ["לא יוצג לך תוכן אלים.", "יוצגו לך נשק, ספורט קרב ותגרות קלות.", "יוצגו לך גם קטטות, דם ופציעות."],
      religion: ["לא יוצגו לך סמלים של דתות אחרות.", "יוצג לך סמל שולי, כמו כנסייה בנוף.", "יוצגו לך גם סמלים בולטים, טקסים ואנשי דת."],
      addictions: ["לא יוצג לך תוכן של התמכרויות.", "יוצגו לך שכרות, עישון וקנאביס.", "יוצגו לך גם סמים קשים והימורים."],
    },
  },
  confirm: {
    title: "שינוי סינון התוכן",
    cancel: "ביטול",
    continue: "המשך",
    finalTitle: "אישור סופי",
    typePrompt: "כדי לאשר, הקלד את המילה",
    word: "מאשר",
    confirm: "אישור השינוי",
    back: "חזרה",
  },
} as const;

export type PersonalCopy = typeof personalCopy;
