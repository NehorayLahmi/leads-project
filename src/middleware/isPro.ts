import { Request, Response, NextFunction } from "express";
import { authenticate } from "./authenticate";

export interface ProRequest extends Request {
  proProfileId?: string;
}

/** נציג בלבד. התפקיד והפרופיל נבדקים מול ה-DB (לא רק מול ה-JWT) */
export async function isPro(req: ProRequest, res: Response, next: NextFunction): Promise<void> {
  const auth = await authenticate(req);
  if (!auth.ok) {
    res.status(auth.status).json({ message: auth.message });
    return;
  }
  if (auth.user.role !== "PRO" || !auth.user.proProfileId) {
    res.status(403).json({ message: "גישה נדחתה — נדרשת הרשאת נציג" });
    return;
  }
  req.proProfileId = auth.user.proProfileId;
  next();
}
