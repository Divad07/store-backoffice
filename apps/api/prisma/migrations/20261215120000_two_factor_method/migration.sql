-- Each staff member chooses how they get their sign-in code: email, SMS or an authenticator app.

-- AlterTable
ALTER TABLE "user" ADD COLUMN "twoFactorMethod" TEXT,
ADD COLUMN "phoneNumber" TEXT;

ALTER TABLE "user" ADD CONSTRAINT "user_twoFactorMethod_check" CHECK ("twoFactorMethod" IN ('email', 'sms', 'totp'));

-- Existing accounts: a verified authenticator app means "totp", any other 2FA account used emailed codes.
UPDATE "user" u
SET "twoFactorMethod" = CASE
  WHEN EXISTS (SELECT 1 FROM "twoFactor" t WHERE t."userId" = u."id" AND t."verified") THEN 'totp'
  ELSE 'email'
END
WHERE u."twoFactorEnabled";
