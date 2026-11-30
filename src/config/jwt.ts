// ─── JWT secret ───────────────────────────────────────────────────────────────
// אין מפתח ברירת מחדל: אם JWT_SECRET חסר או ריק — נכשלים (fail closed).
// הערך עצמו לעולם לא מודפס ללוג או מוחזר בהודעת שגיאה.

export class MissingJwtSecretError extends Error {
  constructor() {
    super("JWT_SECRET is not configured");
    this.name = "MissingJwtSecretError";
  }
}

/** בודק אם JWT_SECRET מוגדר (לא ריק) — בלי לחשוף את הערך */
export function hasJwtSecret(): boolean {
  const value = process.env.JWT_SECRET;
  return typeof value === "string" && value.trim().length > 0;
}

/** מחזיר את ה-secret לחתימה/אימות. זורק MissingJwtSecretError אם חסר או ריק */
export function getJwtSecret(): string {
  if (!hasJwtSecret()) throw new MissingJwtSecretError();
  return process.env.JWT_SECRET as string;
}
