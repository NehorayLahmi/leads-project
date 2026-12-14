-- התחברות עם Google: מזהה Google, וסיסמה אופציונלית לחשבונות Google בלבד
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "User" ADD COLUMN "googleId" TEXT;
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");

-- עיר ומקצוע נקבעים ע"י מנהל אחרי ההרשמה
ALTER TABLE "ProProfile" ALTER COLUMN "city" DROP NOT NULL;
ALTER TABLE "ProProfile" ALTER COLUMN "profession" DROP NOT NULL;
