import { Request, Response, NextFunction } from "express";

/** נזרקת רק מפונקציית ה-origin של cors — כך מזהים שגיאת CORS בוודאות */
export class CorsError extends Error {
  constructor() {
    super("Not allowed by CORS");
    this.name = "CorsError";
  }
}

/**
 * Error handler אחרון. התשובות ללקוח גנריות בלבד — בלי stack, הודעות DB או פרטים פנימיים.
 * - JSON שבור בגוף הבקשה (express.json) → 400
 * - CorsError (רק כשזוהה כשגיאת CORS) → 403
 * - כל השאר → 500 + רישום מלא בלוג השרת
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof CorsError) {
    res.status(403).json({ message: "גישה נדחתה" });
    return;
  }
  const type = (err as { type?: string } | null)?.type;
  if (type === "entity.parse.failed") {
    res.status(400).json({ message: "גוף הבקשה אינו תקין" });
    return;
  }
  console.error((err as Error)?.stack ?? err);
  res.status(500).json({ message: "Internal server error" });
}
