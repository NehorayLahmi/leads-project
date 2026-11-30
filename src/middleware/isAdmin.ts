import { Request, Response, NextFunction } from "express";
import { authenticate } from "./authenticate";

/** מנהל בלבד. התפקיד נבדק מול ה-DB (לא רק מול ה-JWT) */
export async function isAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const auth = await authenticate(req);
  if (!auth.ok) {
    res.status(auth.status).json({ message: auth.message });
    return;
  }
  if (auth.user.role !== "ADMIN") {
    res.status(403).json({ message: "גישה נדחתה — נדרשת הרשאת מנהל" });
    return;
  }
  next();
}
