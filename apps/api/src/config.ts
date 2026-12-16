import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : ["1", "true", "yes", "on"].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  // Public URL of the back office as the browser sees it (the web app proxies /api to this server).
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  STORE_NAME: z.string().default("Store Back Office"),
  REQUIRE_2FA: bool(true),
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(30),
  SESSION_MAX_HOURS: z.coerce.number().int().positive().default(12),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  // Per-IP limit for sign-in and 2FA attempts per minute (separate from the per-account lockout).
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  PASSWORD_RESET_MINUTES: z.coerce.number().int().positive().default(30),
  INVITE_VALID_HOURS: z.coerce.number().int().positive().default(72),
  // Mail: "console" logs emails to the API logs (development). "resend" sends via Resend.
  MAIL_DRIVER: z.enum(["console", "resend"]).default("console"),
  MAIL_FROM: z.string().default("Back Office <no-reply@example.com>"),
  // Campaigns come from this address, so spam complaints about them don't harm order emails. Empty = MAIL_FROM.
  CAMPAIGN_MAIL_FROM: z.string().trim().optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_API_URL: z.string().url().default("https://api.resend.com"),
  // Signing secret (whsec_…) of the Resend webhook that reports deliveries, bounces and clicks. Empty = no tracking.
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  // SMS sign-in codes: "console" prints texts to the API logs. No real SMS provider is connected yet.
  SMS_DRIVER: z.enum(["console"]).default("console"),
  // "Write with AI" on the product form. Empty key = a marked example instead of the AI.
  GEMINI_API_KEY: z.string().trim().optional(),
  AI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  // AI texts the whole store can ask for in 24 hours, since each one uses up the account's quota or credit.
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(100),
  // Folder for uploaded product images. In Docker this is the media-data volume.
  MEDIA_DIR: z.string().default("./media"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join(".")}: ${issue.message}`);
  process.exit(1);
}

export const config = parsed.data;
