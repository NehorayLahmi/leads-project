import { OAuth2Client } from "google-auth-library";

// ─── Google Sign-In ───────────────────────────────────────────────────────────
// הלקוח מקבל ID token מ-Google Identity Services ושולח אותו לכאן.
// מאמתים חתימה, תוקף ו-audience (GOOGLE_CLIENT_ID) מול המפתחות הציבוריים של Google.

export class GoogleAuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

export type GoogleIdentity = {
  sub: string;
  email: string;
  firstName: string;
  lastName: string;
};

let client: OAuth2Client | null = null;

export async function verifyGoogleCredential(credential: unknown): Promise<GoogleIdentity> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    console.error("[google-auth] GOOGLE_CLIENT_ID is not configured");
    throw new GoogleAuthError(503, "התחברות עם Google אינה זמינה כרגע");
  }
  if (typeof credential !== "string" || !credential || credential.length > 4096) {
    throw new GoogleAuthError(400, "חסר אסימון התחברות של Google");
  }

  client ??= new OAuth2Client(clientId);

  let payload;
  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
    payload = ticket.getPayload();
  } catch {
    throw new GoogleAuthError(401, "ההתחברות עם Google נכשלה או פג תוקפה — נסה שוב");
  }

  if (!payload?.sub || !payload.email) {
    throw new GoogleAuthError(401, "ההתחברות עם Google נכשלה — נסה שוב");
  }
  // אימייל לא מאומת לא יכול לשמש לקישור/יצירת חשבון
  if (payload.email_verified !== true) {
    throw new GoogleAuthError(403, "כתובת האימייל בחשבון Google אינה מאומתת");
  }

  return {
    sub: payload.sub,
    email: payload.email.toLowerCase(),
    firstName: payload.given_name?.trim() ?? "",
    lastName: payload.family_name?.trim() ?? "",
  };
}
