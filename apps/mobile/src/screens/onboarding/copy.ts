/**
 * All user-facing Hebrew copy for the onboarding wizard, in one place.
 *
 * This is the app-level i18n seam (ADR 0007): screens never inline Hebrew
 * strings in logic, so a future `t()` layer can swap these for translated
 * catalogs without touching screen code. Copy is written gender-neutrally
 * (inclusive forms like "תוכל/י") per invariant #3 and master spec §3.6.1 —
 * the wizard must never frame a default as "how men/women must behave".
 */
export const onboardingCopy = {
  welcome: {
    // Matches the locked design-lab welcome line (gender-neutral plural).
    tagline: "המרחב החברתי שמכבד את אורח חייכם — ונעים לחזור אליו.",
    createAccount: "יצירת חשבון",
    signIn: "כניסה לחשבון קיים",
  },

  signup: {
    title: "יצירת חשבון",
    nameLabel: "שם מלא",
    emailLabel: "אימייל",
    passwordLabel: "סיסמה",
    genderLabel: "מגדר",
    // Rendered with the two key phrases emphasized; the linked legal documents
    // themselves are pending (see docs/legal/legal-tracker.md).
    termsPrefix: "קראתי ואני מסכים/ה ל",
    termsOfUse: "תנאי השימוש",
    termsAnd: " ול",
    privacyPolicy: "מדיניות הפרטיות",
    submit: "המשך",
    submitting: "יוצר חשבון…",
    haveAccount: "כבר יש לך חשבון?",
    goToSignIn: "כניסה",
    errors: {
      name: "יש להזין שם",
      // Phase 5a: same 2–30 rule as the edit-profile hint (plan §9).
      nameLength: "השם צריך להכיל 2–30 תווים",
      emailRequired: "יש להזין כתובת אימייל",
      emailInvalid: "כתובת אימייל לא תקינה",
      passwordShort: "הסיסמה חייבת לכלול לפחות 6 תווים",
      gender: "יש לבחור מגדר כדי להמשיך",
      terms: "יש לאשר את תנאי השימוש ומדיניות הפרטיות כדי להמשיך",
    },
  },

  defaults: {
    // Step 3 (ADR 0028, phase-5a decision 16): a message plus a quiet link to
    // a read-only sheet of the levels, instead of the toggle list. The same
    // screen, rows and wording for both genders; only the women level differs
    // (invariants #3, #4). "hideWomenAccounts" is withdrawn (decision 6).
    title: "ברירות המחדל שלך",
    body: "שמרנו עבורך הגדרות סינון תוכן מומלצות. תוכל/י לראות ולשנות אותן בכל עת בהגדרות › סינון תוכן.",
    whatWasSet: "מה הוגדר?",
    continue: "הבנתי, המשך",
    sheetTitle: "הגדרות הסינון שלך",
    // Follows the women level's description line in the sheet footer (lab onbDefaultsSheet).
    sheetFooter: "אפשר לשנות בכל עת בהגדרות.",
    close: "סגירה",
  },

  verify: {
    title: "אישור כתובת האימייל",
    // {email} is substituted at render time.
    body: "שלחנו קישור אימות לכתובת {email}. יש לאשר אותו, ואז להיכנס לחשבון.",
    hint: "לא הגיע המייל? כדאי לבדוק גם בתיקיית הספאם.",
    goToSignIn: "מעבר לכניסה",
  },

  signin: {
    title: "כניסה",
    emailLabel: "אימייל",
    passwordLabel: "סיסמה",
    submit: "כניסה",
    submitting: "מתחבר…",
    noAccount: "אין לך חשבון?",
    goToSignUp: "יצירת חשבון",
    errors: {
      emailRequired: "יש להזין כתובת אימייל",
      emailInvalid: "כתובת אימייל לא תקינה",
      passwordRequired: "יש להזין סיסמה",
    },
  },
} as const;

/**
 * Hebrew fallback for auth errors coming back from Supabase/GoTrue (which are
 * English). Mapped by substring so wording changes upstream degrade to the
 * generic message rather than leaking English to the user.
 */
export const authErrorCopy = {
  invalidCredentials: "אימייל או סיסמה שגויים",
  emailNotConfirmed: "יש לאשר את כתובת האימייל לפני הכניסה. בדוק/י את תיבת הדואר.",
  userExists: "כתובת אימייל זו כבר רשומה. אפשר להיכנס לחשבון הקיים.",
  weakPassword: "הסיסמה חלשה מדי. יש לבחור סיסמה חזקה יותר.",
  network: "אירעה תקלת רשת. יש לבדוק את החיבור ולנסות שוב.",
  generic: "משהו השתבש. יש לנסות שוב עוד רגע.",
} as const;
