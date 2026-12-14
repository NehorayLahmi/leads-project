import { Router } from "express";
import { register, login, googleLogin, googleRegister, forgotPassword, resetPassword, getMe } from "../controllers/authController";

const router = Router();

router.get("/me", getMe);
router.post("/register", register);
router.post("/login", login);
router.post("/google", googleLogin);
router.post("/google/register", googleRegister);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

export default router;
