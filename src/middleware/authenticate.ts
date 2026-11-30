import { Request } from "express";
import jwt from "jsonwebtoken";
import prisma from "../config/database";
import { getJwtSecret, MissingJwtSecretError } from "../config/jwt";

export type Role = "ADMIN" | "PRO";

export interface AuthUser {
  userId: string;
  role: Role;               // התפקיד הנוכחי מה-DB (לא מה-JWT)
  proProfileId: string | null; // הפרופיל הנוכחי מה-DB
}

export type AuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; status: 401 | 500 | 503; message: string };

// תוצאה אחת לכל בקשה — כדי שלא תתבצע שאילתת DB כפולה אם יותר מ-middleware אחד רץ
const cache = new WeakMap<Request, Promise<AuthResult>>();

function readToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return (req.cookies as Record<string, string> | undefined)?.auth_token;
}

async function resolve(req: Request): Promise<AuthResult> {
  const token = readToken(req);
  if (!token) return { ok: false, status: 401, message: "נדרשת אימות" };

  let secret: string;
  try {
    secret = getJwtSecret();
  } catch (err) {
    if (err instanceof MissingJwtSecretError) console.error("[auth] JWT_SECRET is not configured — denying access");
    return { ok: false, status: 500, message: "שגיאת שרת" };
  }

  let payload: { userId?: unknown; role?: unknown; proProfileId?: unknown };
  try {
    payload = jwt.verify(token, secret) as typeof payload;
  } catch {
    return { ok: false, status: 401, message: "טוקן לא תקין" };
  }
  if (typeof payload.userId !== "string" || !payload.userId) {
    return { ok: false, status: 401, message: "טוקן לא תקין" };
  }

  // המשתמש והתפקיד הנוכחיים מה-DB — JWT ישן של משתמש שנמחק או שתפקידו השתנה לא מקנה הרשאות
  let dbUser: { id: string; role: Role; proProfile: { id: string } | null } | null;
  try {
    dbUser = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, role: true, proProfile: { select: { id: true } } },
    });
  } catch (err) {
    console.error(`[auth] user lookup failed: ${(err as { name?: string })?.name ?? "error"}`);
    return { ok: false, status: 503, message: "השירות אינו זמין כרגע — נסה שוב בעוד רגע" };
  }
  if (!dbUser) return { ok: false, status: 401, message: "המשתמש אינו קיים — יש להתחבר מחדש" };
  if (payload.role !== dbUser.role) return { ok: false, status: 401, message: "ההרשאות השתנו — יש להתחבר מחדש" };

  const proProfileId = dbUser.proProfile?.id ?? null;
  if (dbUser.role === "PRO" && (payload.proProfileId ?? null) !== proProfileId) {
    return { ok: false, status: 401, message: "ההרשאות השתנו — יש להתחבר מחדש" };
  }

  return { ok: true, user: { userId: dbUser.id, role: dbUser.role, proProfileId } };
}

/** אימות הבקשה: JWT תקין + המשתמש קיים ב-DB עם אותו תפקיד. התוצאה נשמרת לבקשה הנוכחית */
export function authenticate(req: Request): Promise<AuthResult> {
  let pending = cache.get(req);
  if (!pending) {
    pending = resolve(req);
    cache.set(req, pending);
  }
  return pending;
}
