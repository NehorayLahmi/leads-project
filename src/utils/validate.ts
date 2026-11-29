// ─── Validation בלבד ──────────────────────────────────────────────────────────
// הפונקציות כאן בודקות קלט ומחזירות true/false — הן לא משנות אותו.
// קלט לא תקין נדחה (400) ולא "מתוקן" בשקט. HTML escaping נעשה רק בנקודת ההצגה
// (React עושה זאת אוטומטית; בהודעות טלגרם — escapeHtml ב-telegramService).

/** מחרוזת אחרי trim, או null אם הערך אינו מחרוזת */
export function asTrimmedString(val: unknown): string | null {
  return typeof val === "string" ? val.trim() : null;
}

// Email — standard format
export function isValidEmail(email: string): boolean {
  return /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email);
}

/**
 * נרמול מספר טלפון ישראלי לפורמט אחיד שמתחיל ב-0 (ספרות בלבד).
 * מתקבל: 0501234567, 050-123-4567, +972501234567, +972-50-1234567, 972501234567
 * (רווחים, מקפים, נקודות וסוגריים מותרים כמפרידים).
 * מחזיר null למספר מחו"ל, לא תקין, קצר או ארוך מדי.
 */
export function normalizeIsraeliPhone(phone: unknown): string | null {
  if (typeof phone !== "string") return null;
  let d = phone.trim().replace(/[\s\-().]/g, "");
  if (d.startsWith("+972")) d = "0" + d.slice(4);
  else if (d.startsWith("972")) d = "0" + d.slice(3);
  return /^0[0-9]{8,9}$/.test(d) ? d : null;
}

export const PHONE_ERROR = "מספר טלפון לא תקין — יש להזין מספר ישראלי (לדוגמה: 050-1234567 או ‎+972-50-1234567)";

// Israeli mobile/landline — any format accepted by normalizeIsraeliPhone
export function isValidPhone(phone: string): boolean {
  return normalizeIsraeliPhone(phone) !== null;
}

// Phone number shown on a landing page: digits with optional leading "+",
// spaces / hyphens / parentheses allowed, 7–20 chars (allows 05X, +972, +1)
export function isValidLoosePhone(phone: string): boolean {
  if (!/^\+?[0-9\s\-()]{7,20}$/.test(phone)) return false;
  return phone.replace(/\D/g, "").length >= 7;
}

// Name: Hebrew / English letters, regular spaces, hyphens, apostrophes (' ’ ׳ ״) — 2–50 chars.
// רווח רגיל בלבד (לא \s) — Tab, ירידת שורה ותווי בקרה נדחים.
export function isValidName(name: string): boolean {
  return /^[֐-׿יִ-ﭏa-zA-Z '’\-]{2,50}$/.test(name);
}

// Password: min 6, max 100 chars
export function isValidPassword(pass: unknown): pass is string {
  return typeof pass === "string" && pass.length >= 6 && pass.length <= 100;
}

// City / profession slug — the same format the UI produces (a-z, 0-9, hyphens), 2–50 chars
export function isValidSlug(val: string): boolean {
  return /^[a-z0-9-]{2,50}$/.test(val);
}

// Price per lead — non-negative integer
export function isValidPrice(val: unknown): val is number {
  return typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 1_000_000;
}

// ─── Landing page fields ──────────────────────────────────────────────────────
export const LANDING_LIMITS = {
  mainTitle: 200,
  subTitle: 500,
  description: 10_000,
  imageUrl: 2048,
  galleryMax: 10,
} as const;

/**
 * בדיקת שדות התוכן של דף נחיתה. שדה שלא נשלח (undefined) לא נבדק —
 * מתאים גם ליצירה (אחרי בדיקת שדות החובה) וגם לעדכון חלקי.
 * מחזיר הודעת שגיאה, או null אם הכל תקין.
 */
export function validateLandingContent(body: Record<string, unknown>): string | null {
  const { mainTitle, subTitle, description, heroImage, profileImage, galleryImages } = body;

  if (mainTitle !== undefined) {
    if (typeof mainTitle !== "string" || !mainTitle.trim()) return "כותרת ראשית היא שדה חובה";
    if (mainTitle.trim().length > LANDING_LIMITS.mainTitle) return `כותרת ראשית: עד ${LANDING_LIMITS.mainTitle} תווים`;
  }
  if (subTitle !== undefined) {
    if (typeof subTitle !== "string") return "כותרת משנה אינה תקינה";
    if (subTitle.length > LANDING_LIMITS.subTitle) return `כותרת משנה: עד ${LANDING_LIMITS.subTitle} תווים`;
  }
  if (description !== undefined) {
    if (typeof description !== "string") return "תיאור אינו תקין";
    if (description.length > LANDING_LIMITS.description) return `תיאור: עד ${LANDING_LIMITS.description} תווים`;
  }
  if (heroImage !== undefined) {
    if (typeof heroImage !== "string" || heroImage.length > LANDING_LIMITS.imageUrl) return "כתובת התמונה הראשית אינה תקינה";
  }
  if (profileImage !== undefined && profileImage !== null) {
    if (typeof profileImage !== "string" || profileImage.length > LANDING_LIMITS.imageUrl) return "כתובת תמונת הפרופיל אינה תקינה";
  }
  if (galleryImages !== undefined) {
    if (typeof galleryImages !== "string") return "galleryImages אינו JSON תקני";
    let arr: unknown;
    try {
      arr = JSON.parse(galleryImages);
    } catch {
      return "galleryImages אינו JSON תקני";
    }
    if (!Array.isArray(arr) || arr.length > LANDING_LIMITS.galleryMax) return `גלריה: מקסימום ${LANDING_LIMITS.galleryMax} תמונות`;
  }
  return null;
}
