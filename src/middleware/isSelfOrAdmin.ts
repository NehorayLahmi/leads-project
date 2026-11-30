import { Request, Response, NextFunction } from "express";
import { authenticate } from "./authenticate";

/**
 * לנתיבים מהצורה /api/pros/:id — מנהל רשאי לגשת לכל נציג,
 * נציג רשאי לגשת רק לפרופיל של עצמו (req.params.id === הפרופיל שלו).
 * התפקיד והפרופיל נבדקים מול ה-DB (לא רק מול ה-JWT).
 */
export async function isSelfOrAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const auth = await authenticate(req);
  if (!auth.ok) {
    res.status(auth.status).json({ message: auth.message });
    return;
  }
  if (auth.user.role === "ADMIN") {
    next();
    return;
  }
  if (auth.user.role === "PRO" && auth.user.proProfileId && auth.user.proProfileId === req.params.id) {
    next();
    return;
  }
  res.status(403).json({ message: "גישה נדחתה" });
}
