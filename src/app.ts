import express, { Application, Request, Response } from "express";
import cookieParser from "cookie-parser";
import "./config/env"; // טוען את .env (dotenv) — חייב לרוץ לפני שאר המודולים
import router from "./routes";
import cors from "cors";
import { ensureAdminExists } from "./config/bootstrap";
import { CorsError, errorHandler } from "./middleware/errorHandler";
import { hasJwtSecret } from "./config/jwt";
import prisma from "./config/database";
const app: Application = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
const allowedOrigins = [
  process.env.FRONTEND_URL,
  "http://localhost:3000",
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new CorsError());
    }
  },
  credentials: true,
}));
// ─── Health check ─────────────────────────────────────────────────────────────
// לשימוש cron חיצוני (פינג כל ~10 דקות) — שומר את השרת ער ומוודא שהמערכת באמת עובדת:
// השרת עונה וגם מסד הנתונים זמין. תקין → 200 {status:"ok"}; תקלה → 503 {status:"error"}.
// בלי פרטים פנימיים בתשובה (הנתיב ציבורי).
const HEALTH_DB_TIMEOUT_MS = 5000;

app.get("/health", async (_req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  try {
    await Promise.race([
      // קריאה אמיתית מטבלה (שורה אחת, עמודה אחת) — פעילות במסד שמונעת ממנו להירדם
      prisma.settings.findFirst({ select: { id: true } }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("db timeout")), HEALTH_DB_TIMEOUT_MS)),
    ]);
    res.json({ status: "ok" });
  } catch (err) {
    console.error(`[health] database check failed: ${(err as Error)?.message ?? "error"}`);
    res.status(503).json({ status: "error" });
  }
});

app.use("/api", router);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ message: "Route not found" });
});

app.use(errorHandler);

// בלי JWT_SECRET אין אימות בטוח — השרת לא עולה (fail closed). הערך עצמו לא מודפס.
if (!hasJwtSecret()) {
  console.error("[config] JWT_SECRET is not configured — refusing to start");
  process.exit(1);
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, async () => {
  console.log(`Server running on port ${PORT}`);
  await ensureAdminExists();
});

export default app;
