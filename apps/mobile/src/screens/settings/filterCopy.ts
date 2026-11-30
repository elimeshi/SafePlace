import type { ContentGroup } from "@safeplace/visibility-policy";

/**
 * Content filter / Feed preferences / double-confirm copy (ADR 0007). Verbatim
 * from docs/plans/phase-5a-personal-area.md §9 and personal-lab.html (accepted
 * by Eli 2026-11-28) unless marked DRAFT — those strings are not in the lab and
 * wait for Eli's sign-off. Level names, level descriptions and the confirm
 * buttons are @safeplace/ui personalCopy; group names are shared-types.
 * Masculine generic, as Phase 4.
 */
export const filterCopy = {
  back: "חזרה",
  filterTitle: "סינון תוכן",
  intro: "בחר מה מוצג לך. ההגדרות חלות רק עליך, ואפשר לשנות אותן בכל עת.",
  levelThree: "תוכן בוטה — עירום, אכזריות קשה או עבודה זרה — אינו מתפרסם ב-Safe·Place כלל.",
  avatars: { title: "הסינון חל גם על תמונות פרופיל", hint: "כשכבוי, תמונות פרופיל של נשים יוצגו לך. שאר התחומים ממשיכים לחול." },
  suggested: { title: "הצגת פוסטים מוצעים", hint: "פוסטים ציבוריים מאנשים שאינך עוקב אחריהם" },
  feedTitle: "העדפות פיד",
  darkMode: "מצב לילה",
  language: "שפה",
  updated: "ההגדרה עודכנה",
  /** DRAFT: the write failed; nothing changed. */
  saveFailed: "לא הצלחנו לשמור את השינוי. נסה שוב.",
  /** DRAFT: the settings could not be read. */
  loadFailed: { title: "לא הצלחנו לטעון את ההגדרות", message: "ייתכן שאין חיבור לאינטרנט כרגע. נסה שוב בעוד רגע.", action: "נסה שוב" },
  warn: {
    levelLead: (group: string, from: string, to: string) => `אתה עומד לשנות את הסינון בתחום ${group} מ"${from}" ל"${to}".`,
    now: "מעכשיו",
    tail: "השינוי ייכנס לתוקף מיד, ואפשר לשנות שוב בכל עת.",
    /**
     * "From now on …" where it differs from the level's description line
     * (lab WARN.loosen). Every other level reuses its description.
     */
    levelEffect: { sex: { 1: "יוצגו לך תמונות של נשים בלבוש צנוע." } } as Partial<Record<ContentGroup, Partial<Record<number, string>>>>,
    avatarsOff: {
      from: "סינון תמונות פרופיל · מופעל",
      to: "כבוי",
      body: "אתה עומד לכבות את הסינון בתמונות פרופיל. מעכשיו יוצגו לך תמונות פרופיל של נשים; שאר התחומים ממשיכים לחול. השינוי ייכנס לתוקף מיד, ואפשר להפעיל שוב בכל עת.",
    },
    /** DRAFT (the lab shows only turning it off). */
    avatarsOn: {
      from: "סינון תמונות פרופיל · כבוי",
      to: "מופעל",
      body: "אתה עומד להפעיל את הסינון בתמונות פרופיל. מעכשיו הסינון יחול גם על תמונות פרופיל. השינוי ייכנס לתוקף מיד, ואפשר לכבות שוב בכל עת.",
    },
    suggestedOff: {
      from: "פוסטים מוצעים · מוצגים",
      to: "לא מוצגים",
      body: "אתה עומד להפסיק את הצגת הפוסטים המוצעים. מעכשיו יוצגו לך רק פוסטים מאנשים ומקבוצות שאתה עוקב אחריהם. השינוי ייכנס לתוקף מיד, ואפשר לשנות שוב בכל עת.",
    },
    /** DRAFT (the lab shows only turning them off). */
    suggestedOn: {
      from: "פוסטים מוצעים · לא מוצגים",
      to: "מוצגים",
      body: "אתה עומד להתחיל להציג פוסטים מוצעים. מעכשיו יוצגו לך גם פוסטים ציבוריים מאנשים שאינך עוקב אחריהם. השינוי ייכנס לתוקף מיד, ואפשר לשנות שוב בכל עת.",
    },
  },
} as const;
