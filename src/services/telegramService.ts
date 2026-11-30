import prisma from "../config/database";
import type { JobKind } from "./jobStatusService";

const BOT_TOKEN       = process.env.TELEGRAM_BOT_TOKEN ?? "";
const ADMIN_CHAT_ID   = process.env.TELEGRAM_CHAT_ID   ?? "";

type InlineKeyboard = { inline_keyboard: { text: string; callback_data: string }[][] };

/**
 * Escaping לערך דינמי שמשולב בהודעת טלגרם עם parse_mode: "HTML".
 * יש להפעיל פעם אחת בלבד, על הערך הגולמי, בנקודת השילוב בהודעה.
 */
export function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Timeout לקריאה ל-Telegram — כדי שתקלה בטלגרם לא תעכב תשובה ללקוח */
export const TELEGRAM_TIMEOUT_MS = 5_000;

/**
 * קריאה ל-Telegram Bot API. לעולם לא זורקת — כשל נרשם בלוג בלבד.
 * הלוג לא כולל את הטוקן, את כתובת ה-API, את תוכן ההודעה או את ה-chat_id.
 */
async function callTelegram(method: string, payload: Record<string, unknown>): Promise<void> {
  if (!BOT_TOKEN) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      // Telegram מחזיר { ok: false, error_code, description } — description הוא סיבה כללית
      // (למשל "Forbidden: bot was blocked by the user"), בלי מידע רגיש
      const body = (await res.json().catch(() => null)) as { description?: unknown } | null;
      const description = typeof body?.description === "string" ? body.description.slice(0, 200) : "";
      console.error(`[telegram/${method}] failed: HTTP ${res.status}${description ? ` — ${description}` : ""}`);
    }
  } catch (err) {
    const e = err as { name?: string };
    const reason = e?.name === "TimeoutError" ? `timeout after ${TELEGRAM_TIMEOUT_MS}ms` : (e?.name ?? "network error");
    console.error(`[telegram/${method}] failed: ${reason}`);
  }
}

async function send(chatId: string, message: string, replyMarkup?: InlineKeyboard): Promise<void> {
  if (!chatId) return;
  await callTelegram("sendMessage", {
    chat_id: chatId,
    text: message,
    parse_mode: "HTML",
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export function isAdminChat(chatId: string): boolean {
  return !!ADMIN_CHAT_ID && chatId === ADMIN_CHAT_ID;
}

// ─── "האם נסגרה עסקה" — כפתורי סימון על הודעת ליד / שיחה / וואטסאפ ───────────
// callback_data: "job:l:<id>:1" (ליד) / "job:c:<id>:0" (שיחה)  — מוגבל ל-64 בתים בטלגרם.
// פורמט ישן "job:<leadId>:1" (הודעות שכבר נשלחו) עדיין נתמך ומתפרש כליד.
const JOB_CALLBACK_RE = /^job:(?:([lc]):)?([0-9a-f-]{36}):([01])$/i;

export function parseJobCallback(data: string): { kind: JobKind; id: string; jobClosed: boolean } | null {
  const m = JOB_CALLBACK_RE.exec(data);
  if (!m) return null;
  return { kind: m[1]?.toLowerCase() === "c" ? "call" : "lead", id: m[2], jobClosed: m[3] === "1" };
}

export function jobKeyboard(kind: JobKind, id: string, jobClosed: boolean | null): InlineKeyboard {
  const k = kind === "call" ? "c" : "l";
  return {
    inline_keyboard: [[
      { text: `${jobClosed === true  ? "☑️" : "⬜"} נסגרה עסקה`, callback_data: `job:${k}:${id}:1` },
      { text: `${jobClosed === false ? "☑️" : "⬜"} לא נסגרה`,   callback_data: `job:${k}:${id}:0` },
    ]],
  };
}

export async function answerCallbackQuery(callbackQueryId: string, text: string): Promise<void> {
  await callTelegram("answerCallbackQuery", { callback_query_id: callbackQueryId, text });
}

export async function editMessageReplyMarkup(
  chatId: string,
  messageId: number,
  replyMarkup: InlineKeyboard
): Promise<void> {
  await callTelegram("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: replyMarkup });
}

/**
 * ניתוק נציג מהבוט: מוחק את ה-chatId (וקוד אימות פתוח, אם יש) ושולח הודעת פרידה לצ'אט הישן.
 * מחזיר "not_found" אם הנציג לא קיים, "not_linked" אם לא היה מחובר.
 */
export async function unlinkProTelegram(
  proId: string,
  farewell: string
): Promise<"ok" | "not_found" | "not_linked"> {
  const pro = await prisma.proProfile.findUnique({ where: { id: proId }, select: { telegramChatId: true } });
  if (!pro) return "not_found";
  if (!pro.telegramChatId) return "not_linked";

  await prisma.proProfile.update({
    where: { id: proId },
    data: { telegramChatId: null, verificationCode: null },
  });
  await send(pro.telegramChatId, farewell);
  return "ok";
}

export async function sendTelegram(chatId: string | null | undefined, message: string): Promise<void> {
  const target = chatId?.trim() || ADMIN_CHAT_ID;
  await send(target, message);
}

/**
 * התראה לנציג ולמנהל על ליד / שיחה שכבר נשמרו.
 * לעולם לא זורקת: כשל בהתראה (טלגרם או קריאת ההגדרות מה-DB) נרשם בלוג בלבד,
 * כדי שהבקשה שכבר שמרה את הליד לא תוחזר ככישלון — ולא ייווצר ליד כפול בניסיון חוזר.
 */
export async function notifyProAndMaybeAdmin(
  proChatId: string | null | undefined,
  message: string,
  replyMarkup?: InlineKeyboard
): Promise<void> {
  try {
    if (proChatId) {
      await send(proChatId, message, replyMarkup);
    }

    if (!ADMIN_CHAT_ID) return;
    const settings = await prisma.settings.upsert({
      where:  { id: "singleton" },
      update: {},
      create: { id: "singleton", adminNotifyAll: true },
    });
    if (settings.adminNotifyAll) {
      await send(ADMIN_CHAT_ID, message, replyMarkup);
    }
  } catch (err) {
    console.error(`[notify] failed: ${(err as { name?: string })?.name ?? "error"}`);
  }
}
