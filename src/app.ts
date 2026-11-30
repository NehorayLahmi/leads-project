import express, { Application, Request, Response } from "express";
import cookieParser from "cookie-parser";
import { config } from "./config/env";
import router from "./routes";
import cors from "cors";
import { ensureAdminExists } from "./config/bootstrap";
import { CorsError, errorHandler } from "./middleware/errorHandler";
import { hasJwtSecret } from "./config/jwt";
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
app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", env: config.nodeEnv });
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
