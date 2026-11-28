/**
 * Sign-in copy (lab screens login, mfa, mfaEnroll, deactivated). Verbatim from
 * the locked lab unless marked "Not in the lab", which Eli signs off before ship.
 */
export const authCopy = {
  login: {
    title: "כניסה לצוות",
    body: "הכניסה לאנשי צוות בלבד. חשבונות של משתמשי האפליקציה אינם פועלים כאן.",
    email: "אימייל עבודה",
    password: "סיסמה",
    submit: "כניסה",
    forgot: "שכחת סיסמה? פנה למנהל בכיר.",
  },
  mfa: {
    title: "אימות דו-שלבי",
    body: "הזן את הקוד בן 6 הספרות מאפליקציית האימות שלך.",
    submit: "אימות",
    lost: "אין לך גישה לאפליקציית האימות? פנה למנהל בכיר לאיפוס.",
    /** Not in the lab: accessible name of the 6-digit input. */
    codeLabel: "קוד אימות",
  },
  enroll: {
    title: "הגדרת אימות דו-שלבי",
    body: "סרוק את הקוד באפליקציית אימות (למשל Google Authenticator), ואז הזן את הקוד שמופיע בה.",
    code: "קוד מהאפליקציה",
    submit: "הפעלה",
    /** Not in the lab: accessible names for the QR and the copy button. */
    qrLabel: "קוד QR להגדרת האימות",
    copySecret: "העתקת המפתח",
  },
  deactivated: {
    title: "החשבון הושבת",
    body: "החשבון שלך בקונסולה אינו פעיל יותר. אם לדעתך זו טעות, פנה למנהל הצוות.",
    back: "חזרה למסך הכניסה",
  },
  /** Not in the lab: error lines, shown in the lab's red banner style. */
  errors: {
    invalid_credentials: "האימייל או הסיסמה שגויים.",
    invalid_code: "הקוד שגוי או שפג תוקפו. נסה שוב.",
    network: "אין חיבור כרגע. נסה שוב בעוד רגע.",
    not_staff: "החשבון הזה אינו חשבון צוות.",
  },
} as const;
