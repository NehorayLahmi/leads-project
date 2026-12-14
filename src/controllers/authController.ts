import { Request, Response } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { Prisma, UserRole } from "@prisma/client";
import prisma from "../config/database";
import { sendEmail } from "../services/emailService";
import { getJwtSecret } from "../config/jwt";
import { authenticate } from "../middleware/authenticate";
import { verifyGoogleCredential, GoogleAuthError, type GoogleIdentity } from "../services/googleAuthService";
import { asTrimmedString, isValidEmail, normalizeIsraeliPhone, isValidName, isValidPassword, PHONE_ERROR } from "../utils/validate";

const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? "7d";
const BCRYPT_ROUNDS = 10;
const NAME_ERROR = "שם לא תקין — יש להזין שם בעברית או באנגלית בלבד (2–50 תווים)";

type SessionUser = {
  id: string;
  email: string;
  role: UserRole;
  proProfile: { id: string; firstName: string; lastName: string; profession: string | null; city: string | null } | null;
};

const SESSION_USER_SELECT = {
  id: true,
  email: true,
  role: true,
  proProfile: { select: { id: true, firstName: true, lastName: true, profession: true, city: true } },
} as const;

/** חותם JWT, שומר אותו בעוגייה ומחזיר את תשובת ההתחברות (משותף לסיסמה ול-Google) */
function sendSession(res: Response, user: SessionUser, status = 200): void {
  const token = jwt.sign(
    { userId: user.id, email: user.email, role: user.role, proProfileId: user.proProfile?.id },
    getJwtSecret(), // זורק אם JWT_SECRET חסר → 500, בלי טוקן
    { expiresIn: JWT_EXPIRES_IN } as jwt.SignOptions
  );

  res.cookie("auth_token", token, {
    httpOnly: true,
    secure: true,
    sameSite: "none",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.status(status).json({
    message: "התחברות בוצעה בהצלחה",
    token,
    user: { id: user.id, email: user.email, role: user.role, proProfile: user.proProfile },
  });
}

/** בדיקת שם + טלפון לנציג חדש. מחזיר הודעת שגיאה או את הערכים המנורמלים */
function validateNewPro(firstName: unknown, lastName: unknown, phone: unknown):
  { error: string } | { firstName: string; lastName: string; phone: string } {
  const first = asTrimmedString(firstName) ?? "";
  const last = asTrimmedString(lastName) ?? "";
  if (!isValidName(first) || !isValidName(last)) return { error: NAME_ERROR };
  // נשמר בפורמט אחיד שמתחיל ב-0
  const phoneNormalized = normalizeIsraeliPhone(phone);
  if (!phoneNormalized) return { error: PHONE_ERROR };
  return { firstName: first, lastName: last, phone: phoneNormalized };
}

// POST /api/auth/register
// יוצר User + ProProfile. עיר ומקצוע לא נקבעים כאן — המנהל משלים אותם מפאנל הנציגים.
export const register = async (req: Request, res: Response): Promise<void> => {
  const { email, password, firstName, lastName, phone } = (req.body ?? {}) as Record<string, unknown>;

  const emailClean = (asTrimmedString(email) ?? "").toLowerCase();

  if (!emailClean || !password || !asTrimmedString(firstName) || !asTrimmedString(lastName) || !asTrimmedString(phone)) {
    res.status(400).json({ message: "שדות חסרים: email, password, firstName, lastName, phone הם שדות חובה" });
    return;
  }
  if (!isValidEmail(emailClean)) {
    res.status(400).json({ message: "כתובת אימייל לא תקינה" });
    return;
  }
  if (!isValidPassword(password)) {
    res.status(400).json({ message: "הסיסמה חייבת להכיל בין 6 ל-100 תווים" });
    return;
  }
  const pro = validateNewPro(firstName, lastName, phone);
  if ("error" in pro) {
    res.status(400).json({ message: pro.error });
    return;
  }

  try {
    const existing = await prisma.user.findUnique({ where: { email: emailClean } });
    if (existing) {
      res.status(409).json({ message: "כתובת האימייל כבר רשומה במערכת" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const user = await prisma.user.create({
      data: {
        email: emailClean,
        passwordHash,
        role: "PRO",
        proProfile: { create: pro },
      },
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true,
        proProfile: {
          select: { id: true, firstName: true, lastName: true, phone: true, city: true, profession: true },
        },
      },
    });

    res.status(201).json({ message: "המשתמש נרשם בהצלחה", user });
  } catch (error) {
    console.error("[auth/register] שגיאה:", error);
    res.status(500).json({ message: "שגיאת שרת פנימית בעת הרשמה" });
  }
};

// POST /api/auth/login
export const login = async (req: Request, res: Response): Promise<void> => {
  const { email, password } = (req.body ?? {}) as { email?: unknown; password?: unknown };

  const emailClean = (asTrimmedString(email) ?? "").toLowerCase();

  if (!emailClean || typeof password !== "string" || !password) {
    res.status(400).json({ message: "שדות חסרים: email ו-password הם שדות חובה" });
    return;
  }
  if (!isValidEmail(emailClean)) {
    res.status(400).json({ message: "כתובת אימייל לא תקינה" });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email: emailClean },
      select: { ...SESSION_USER_SELECT, passwordHash: true },
    });

    if (!user) {
      res.status(401).json({ message: "פרטי הכניסה שגויים" });
      return;
    }
    // חשבון שנפתח עם Google ואין לו סיסמה
    if (!user.passwordHash) {
      res.status(401).json({ message: "החשבון הזה נפתח עם Google — יש להתחבר עם Google" });
      return;
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      res.status(401).json({ message: "פרטי הכניסה שגויים" });
      return;
    }

    sendSession(res, user);
  } catch (error) {
    console.error("[auth/login] שגיאה:", error);
    res.status(500).json({ message: "שגיאת שרת פנימית בעת התחברות" });
  }
};

/** מאמת את ה-credential. בכישלון שולח 4xx/503 ומחזיר null */
async function verifyGoogleOrReply(res: Response, credential: unknown): Promise<GoogleIdentity | null> {
  try {
    return await verifyGoogleCredential(credential);
  } catch (err) {
    if (err instanceof GoogleAuthError) {
      res.status(err.status).json({ message: err.message });
      return null;
    }
    throw err;
  }
}

// POST /api/auth/google  { credential }
// משתמש קיים (לפי googleId, או לפי אימייל ש-Google אימת) → מחובר.
// משתמש חדש → { needsRegistration: true, profile } — הלקוח משלים שם וטלפון ושולח ל-/google/register.
export const googleLogin = async (req: Request, res: Response): Promise<void> => {
  try {
    const google = await verifyGoogleOrReply(res, (req.body as { credential?: unknown } | undefined)?.credential);
    if (!google) return;

    let user: SessionUser | null = await prisma.user.findUnique({ where: { googleId: google.sub }, select: SESSION_USER_SELECT });
    if (!user) {
      const byEmail = await prisma.user.findUnique({ where: { email: google.email }, select: { id: true, googleId: true } });
      if (byEmail) {
        // האימייל כבר מקושר לחשבון Google אחר — לא מחליפים בשקט
        if (byEmail.googleId && byEmail.googleId !== google.sub) {
          res.status(409).json({ message: "האימייל מקושר לחשבון Google אחר" });
          return;
        }
        // Google אימת שהאימייל שייך למשתמש → קישור החשבון הקיים
        user = await prisma.user.update({
          where: { id: byEmail.id },
          data: { googleId: google.sub },
          select: SESSION_USER_SELECT,
        });
      }
    }

    if (!user) {
      res.json({
        needsRegistration: true,
        profile: { email: google.email, firstName: google.firstName, lastName: google.lastName },
      });
      return;
    }

    sendSession(res, user);
  } catch (error) {
    console.error("[auth/google] שגיאה:", error);
    res.status(500).json({ message: "שגיאת שרת פנימית בעת התחברות עם Google" });
  }
};

// POST /api/auth/google/register  { credential, firstName, lastName, phone, terms }
// יוצר נציג חדש מחשבון Google (ללא סיסמה, ללא עיר/מקצוע) ומחבר אותו
export const googleRegister = async (req: Request, res: Response): Promise<void> => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    const google = await verifyGoogleOrReply(res, body.credential);
    if (!google) return;

    const pro = validateNewPro(body.firstName, body.lastName, body.phone);
    if ("error" in pro) {
      res.status(400).json({ message: pro.error });
      return;
    }
    if (body.terms !== true) {
      res.status(400).json({ message: "יש לאשר את תנאי השימוש" });
      return;
    }

    const existing = await prisma.user.findFirst({
      where: { OR: [{ googleId: google.sub }, { email: google.email }] },
      select: { id: true },
    });
    if (existing) {
      res.status(409).json({ message: "החשבון כבר רשום — יש להתחבר" });
      return;
    }

    const user = await prisma.user.create({
      data: {
        email: google.email,
        googleId: google.sub,
        role: "PRO",
        proProfile: { create: pro },
      },
      select: SESSION_USER_SELECT,
    });

    sendSession(res, user, 201);
  } catch (error) {
    // מרוץ בין שתי בקשות הרשמה מקבילות
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      res.status(409).json({ message: "החשבון כבר רשום — יש להתחבר" });
      return;
    }
    console.error("[auth/google/register] שגיאה:", error);
    res.status(500).json({ message: "שגיאת שרת פנימית בעת הרשמה עם Google" });
  }
};

// POST /api/auth/forgot-password
export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  // אותה נורמליזציה כמו בהרשמה ובהתחברות — האימייל נשמר באותיות קטנות
  const email = (asTrimmedString((req.body as { email?: unknown }).email) ?? "").toLowerCase();

  if (!email) {
    res.status(400).json({ message: "שדה חובה: email" });
    return;
  }

  const successMessage = "אם האימייל קיים במערכת, ישלח אליו קישור לאיפוס סיסמה";

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      res.json({ message: successMessage });
      return;
    }

    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000);

    await prisma.user.update({
      where: { email },
      data: { resetToken, resetTokenExpiry },
    });

    const resetLink = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;

    await sendEmail(
      email,
      "איפוס סיסמה — מערכת הלידים",
      `
        <div dir="rtl" style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
          <h2>איפוס סיסמה</h2>
          <p>שלום,</p>
          <p>קיבלנו בקשה לאיפוס הסיסמה שלך. לחץ על הכפתור למטה לאיפוס:</p>
          <a href="${resetLink}"
             style="display:inline-block;padding:12px 24px;background:#4F46E5;color:#fff;text-decoration:none;border-radius:6px;margin:16px 0;">
            אפס סיסמה
          </a>
          <p>הקישור בתוקף למשך שעה אחת.</p>
          <p>אם לא ביקשת איפוס סיסמה, התעלם מהודעה זו.</p>
          <hr/>
          <small style="color:#888;">הקישור הישיר: ${resetLink}</small>
        </div>
      `
    );

    res.json({ message: successMessage });
  } catch (error) {
    console.error("[auth/forgot-password] שגיאה:", error);
    res.status(500).json({ message: "שגיאת שרת פנימית בעת איפוס הסיסמה" });
  }
};

// GET /api/auth/me
// אימות דרך המנגנון המשותף: טוקן חסר/לא תקין, משתמש שנמחק או שתפקידו השתנה → 401;
// כשל DB → 503 (תקלה זמנית, לא "לא מחובר"); JWT_SECRET חסר → 500.
export const getMe = async (req: Request, res: Response): Promise<void> => {
  const auth = await authenticate(req);
  if (!auth.ok) {
    res.status(auth.status).json({ message: auth.message });
    return;
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: auth.user.userId },
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true,
        proProfile: {
          select: { id: true, firstName: true, lastName: true, phone: true, city: true, profession: true, isActive: true },
        },
      },
    });
    if (!user) {
      res.status(401).json({ message: "משתמש לא נמצא" });
      return;
    }
    res.json({ user });
  } catch (err) {
    console.error(`[auth/me] user lookup failed: ${(err as { name?: string })?.name ?? "error"}`);
    res.status(503).json({ message: "השירות אינו זמין כרגע — נסה שוב בעוד רגע" });
  }
};

// POST /api/auth/reset-password
export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  const { token, password } = req.body as { token: string; password: string };

  if (typeof token !== "string" || !token || !password) {
    res.status(400).json({ message: "שדות חסרים: token ו-password הם שדות חובה" });
    return;
  }
  // אותו כלל כמו בהרשמה
  if (!isValidPassword(password)) {
    res.status(400).json({ message: "הסיסמה חייבת להכיל בין 6 ל-100 תווים" });
    return;
  }

  try {
    const user = await prisma.user.findFirst({
      where: { resetToken: token, resetTokenExpiry: { gt: new Date() } },
    });

    if (!user) {
      res.status(400).json({ message: "הקישור לאיפוס הסיסמה אינו תקין או פג תוקף" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, resetToken: null, resetTokenExpiry: null },
    });

    res.json({ message: "הסיסמה אופסה בהצלחה. כעת ניתן להתחבר עם הסיסמה החדשה." });
  } catch (error) {
    console.error("[auth/reset-password] שגיאה:", error);
    res.status(500).json({ message: "שגיאת שרת פנימית בעת איפוס הסיסמה" });
  }
};
