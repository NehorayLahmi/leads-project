import { Request, Response } from "express";
import prisma from "../config/database";
import { notifyProAndMaybeAdmin, jobKeyboard, escapeHtml } from "../services/telegramService";
import { asTrimmedString, isValidName, normalizeIsraeliPhone, PHONE_ERROR } from "../utils/validate";

interface LeadBody {
  clientName: unknown;
  clientPhone: unknown;
  city: unknown;
  profession: unknown;
}

// עיר/מקצוע של ליד מגיעים מכתובת דף הנחיתה — בודקים סוג ואורך בלבד, כדי לא לאבד לידים
const LEAD_SLUG_MAX = 100;

// POST /api/webhook/form
export const handleFormLead = async (req: Request, res: Response): Promise<void> => {
  const body = req.body as LeadBody;

  const name       = asTrimmedString(body.clientName)  ?? "";
  const rawPhone   = asTrimmedString(body.clientPhone) ?? "";
  const city       = asTrimmedString(body.city)        ?? "";
  const profession = asTrimmedString(body.profession)  ?? "";

  if (!name || !rawPhone || !city || !profession) {
    res.status(400).json({ message: "שדות חסרים: clientName, clientPhone, city, profession הם שדות חובה" });
    return;
  }
  if (city.length > LEAD_SLUG_MAX || profession.length > LEAD_SLUG_MAX) {
    res.status(400).json({ message: "עיר / מקצוע לא תקינים" });
    return;
  }
  if (!isValidName(name)) {
    res.status(400).json({ message: "שם לא תקין — יש להזין שם מלא בעברית או באנגלית (2–50 תווים)" });
    return;
  }
  // נשמר (ומוצג בהתראה) בפורמט אחיד שמתחיל ב-0
  const phone = normalizeIsraeliPhone(rawPhone);
  if (!phone) {
    res.status(400).json({ message: PHONE_ERROR });
    return;
  }

  try {
    // Match by city + profession — both must align for an accurate assignment
    const pro = await prisma.proProfile.findFirst({
      where: { city, profession, isActive: true },
    });

    if (pro) {
      const lead = await prisma.lead.create({
        data: {
          clientName: name,
          clientPhone: phone,
          city,
          profession,
          status: "ASSIGNED",
          proId: pro.id,
        },
      });

      await notifyProAndMaybeAdmin(
        pro.telegramChatId,
        `🔔 <b>ליד חדש הגיע!</b>\n\n👤 <b>שם לקוח:</b> ${escapeHtml(name)}\n📞 <b>טלפון:</b> ${escapeHtml(phone)}\n📍 <b>עיר:</b> ${escapeHtml(city)}\n🛠 <b>שירות:</b> ${escapeHtml(profession)}`,
        jobKeyboard("lead", lead.id, null)
      );

      res.status(201).json({
        success: true,
        assigned: true,
        leadId: lead.id,
        pro: { id: pro.id, name: `${pro.firstName} ${pro.lastName}`, phone: pro.phone },
      });
    } else {
      const lead = await prisma.lead.create({
        data: {
          clientName: name,
          clientPhone: phone,
          city,
          profession,
          status: "NEW",
          proId: null,
        },
      });

      console.log(`[ליד לא משויך] לא נמצא נציג פעיל עבור "${profession}" ב-"${city}". מזהה ליד: ${lead.id}`);
      await notifyProAndMaybeAdmin(
        null,
        `⚠️ <b>ליד לא משויך!</b>\n\n👤 <b>שם לקוח:</b> ${escapeHtml(name)}\n📞 <b>טלפון:</b> ${escapeHtml(phone)}\n📍 <b>עיר:</b> ${escapeHtml(city)}\n🛠 <b>שירות:</b> ${escapeHtml(profession)}\n\nאין נציג פעיל — יש לטפל ידנית.`,
        jobKeyboard("lead", lead.id, null)
      );

      res.status(201).json({
        success: true,
        assigned: false,
        leadId: lead.id,
        message: `לא נמצא נציג פעיל עבור: ${profession} ב-${city}. הליד נשמר לעיבוד ידני.`,
      });
    }
  } catch (error) {
    console.error("[webhook/form] שגיאה:", error);
    res.status(500).json({ message: "שגיאת שרת פנימית בעת עיבוד נתוני הטופס" });
  }
};
