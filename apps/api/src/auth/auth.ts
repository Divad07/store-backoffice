import { hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";
import { audit, clientInfo } from "../audit/audit.js";
import { config } from "../config.js";
import { sendMail } from "../mail/mailer.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreName } from "../store/store-settings.js";
import { CODE_MINUTES, deliverCode, getTwoFactorState, maskPhone, recordMethodChange } from "./two-factor-method.js";

// OWASP-recommended Argon2id parameters (19 MiB, 2 iterations).
const ARGON2_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

const GENERIC_LOGIN_ERROR = "Invalid email or password";

const normalizeEmail = (email: unknown) => String(email ?? "").trim().toLowerCase();

/** Count a failed password attempt; lock the account after LOGIN_MAX_ATTEMPTS. */
async function recordFailedLogin(email: string, info: ReturnType<typeof clientInfo>) {
  const now = new Date();
  const existing = await prisma.loginThrottle.findUnique({ where: { email } });
  // Start counting again once a previous lock has expired.
  const previous = existing?.lockedUntil && existing.lockedUntil <= now ? 0 : existing?.failedAttempts ?? 0;
  const attempts = previous + 1;
  const lock = attempts >= config.LOGIN_MAX_ATTEMPTS;
  const lockedUntil = lock ? new Date(now.getTime() + config.LOGIN_LOCK_MINUTES * 60_000) : null;

  await prisma.loginThrottle.upsert({
    where: { email },
    create: { email, failedAttempts: attempts, lastFailedAt: now, lockedUntil },
    update: { failedAttempts: attempts, lastFailedAt: now, lockedUntil },
  });

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  await audit({ action: "SIGN_IN_FAILED", email, targetId: user?.id, ...info, metadata: { attempt: attempts } });

  if (lock) {
    await audit({ action: "ACCOUNT_LOCKED", email, targetId: user?.id, ...info, metadata: { minutes: config.LOGIN_LOCK_MINUTES } });
    await alertOwners(email, info.ipAddress);
  }
}

async function alertOwners(lockedEmail: string, ip: string | null) {
  const storeName = await getStoreName();
  const owners = await prisma.user.findMany({ where: { role: "OWNER", status: "ACTIVE" }, select: { email: true } });
  await Promise.all(
    owners.map((o) =>
      sendMail({
        to: o.email,
        subject: `[${storeName}] Back office account locked: ${lockedEmail}`,
        text:
          `The back office account ${lockedEmail} was locked for ${config.LOGIN_LOCK_MINUTES} minutes ` +
          `after ${config.LOGIN_MAX_ATTEMPTS} failed sign-in attempts.\n\n` +
          `Last attempt from IP: ${ip ?? "unknown"}\nTime: ${new Date().toISOString()}\n\n` +
          `If this wasn't the staff member, review the audit log and consider disabling the account.`,
      }),
    ),
  );
}

async function markSignedIn(userId: string, email: string, info: ReturnType<typeof clientInfo>) {
  await prisma.loginThrottle.deleteMany({ where: { email } });
  await prisma.user.update({ where: { id: userId }, data: { lastSignInAt: new Date() } });
  await audit({ action: "SIGN_IN_SUCCESS", actorId: userId, email, ...info });
}

const isFailure = (returned: unknown) =>
  returned instanceof Error || (returned as { status?: unknown })?.status === "UNAUTHORIZED";

/**
 * Sign-in auditing and 2FA method selection for /sign-in/email.
 *
 * Better Auth runs `hooks.after` before plugin hooks, so only a plugin listed after
 * `twoFactor` sees whether the password step ended in a 2FA challenge.
 */
const signInHooks = {
  id: "backoffice-sign-in",
  hooks: {
    after: [
      {
        matcher: (ctx) => ctx.path === "/sign-in/email",
        handler: createAuthMiddleware(async (ctx) => {
          const returned = ctx.context.returned as unknown;
          const email = normalizeEmail(ctx.body?.email);
          const info = clientInfo(ctx.headers);

          if (isFailure(returned)) {
            const status = (returned as APIError).status;
            // Only wrong credentials count towards the lockout (not rate limits or locks).
            if (status === "UNAUTHORIZED" || status === 401) await recordFailedLogin(email, info);
            return;
          }

          const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
          if (!user) return;

          if ((returned as { twoFactorRedirect?: boolean })?.twoFactorRedirect) {
            await prisma.loginThrottle.deleteMany({ where: { email } });
            const { method, phoneNumber } = await getTwoFactorState(user.id);
            await audit({ action: "SIGN_IN_PASSWORD_OK_2FA_PENDING", actorId: user.id, email, ...info, metadata: { method } });
            // Offer only the method this person set up ("otp" is Better Auth's name for a code it sends).
            return ctx.json({
              twoFactorRedirect: true,
              twoFactorMethods: [method === "totp" ? "totp" : "otp"],
              codeChannel: method === "totp" ? null : method,
              // Last digits only, so the sign-in screen can say where the text went.
              phoneHint: method === "sms" ? maskPhone(phoneNumber) : null,
            });
          }

          await markSignedIn(user.id, email, info);
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

export const auth = betterAuth({
  appName: config.STORE_NAME,
  baseURL: config.BETTER_AUTH_URL,
  basePath: "/api/auth",
  secret: config.BETTER_AUTH_SECRET,
  trustedOrigins: config.WEB_ORIGIN.split(",").map((o) => o.trim()),
  database: prismaAdapter(prisma, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    // Staff are invited by the Owner; nobody can sign themselves up to the back office.
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: config.PASSWORD_RESET_MINUTES * 60,
    revokeSessionsOnPasswordReset: true,
    password: {
      hash: (password) => argon2Hash(password, ARGON2_OPTIONS),
      verify: ({ hash, password }) => argon2Verify(hash, password),
    },
    sendResetPassword: async ({ user, token }) => {
      const link = `${config.WEB_ORIGIN.split(",")[0]}/reset-password?token=${encodeURIComponent(token)}`;
      const storeName = await getStoreName();
      await sendMail({
        to: user.email,
        subject: `[${storeName}] Reset your back office password`,
        text:
          `Hi ${user.name},\n\nUse the link below to choose a new password. ` +
          `It is valid for ${config.PASSWORD_RESET_MINUTES} minutes.\n\n${link}\n\n` +
          `If you didn't ask for this, you can ignore this email.`,
      });
    },
    onPasswordReset: async ({ user }, request) => {
      const info = clientInfo(request?.headers);
      const staff = await prisma.user.findUnique({ where: { id: user.id }, select: { status: true } });
      // Accepting an invite = setting a password for the first time.
      if (staff?.status === "INVITED") {
        await prisma.user.update({ where: { id: user.id }, data: { status: "ACTIVE", emailVerified: true } });
      }
      await prisma.loginThrottle.deleteMany({ where: { email: user.email } });
      await audit({ action: "PASSWORD_RESET", actorId: user.id, email: user.email, ...info, metadata: { firstPassword: staff?.status === "INVITED" } });
    },
  },

  user: {
    additionalFields: {
      role: { type: "string", input: false, required: false },
      status: { type: "string", input: false, required: false },
      // Changed only through /api/me/two-factor (and the authenticator setup), never by /update-user.
      twoFactorMethod: { type: "string", input: false, required: false },
      phoneNumber: { type: "string", input: false, required: false },
    },
  },

  session: {
    // Absolute lifetime: 12 hours. updateAge = expiresIn means the session is never extended.
    expiresIn: config.SESSION_MAX_HOURS * 60 * 60,
    updateAge: config.SESSION_MAX_HOURS * 60 * 60,
    // Always read the session from the database so revocation takes effect immediately.
    cookieCache: { enabled: false },
    additionalFields: {
      lastActiveAt: { type: "date", input: false, required: false },
    },
  },

  advanced: {
    cookiePrefix: "backoffice",
    useSecureCookies: config.BETTER_AUTH_URL.startsWith("https://"),
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    ipAddress: { ipAddressHeaders: ["x-forwarded-for", "x-real-ip"] },
  },

  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: config.AUTH_RATE_LIMIT_PER_MINUTE },
      "/two-factor/verify-totp": { window: 60, max: config.AUTH_RATE_LIMIT_PER_MINUTE },
      "/two-factor/verify-backup-code": { window: 60, max: config.AUTH_RATE_LIMIT_PER_MINUTE },
      "/two-factor/verify-otp": { window: 60, max: config.AUTH_RATE_LIMIT_PER_MINUTE },
      // Each request sends an email or a text, so keep this low.
      "/two-factor/send-otp": { window: 60, max: 3 },
      "/request-password-reset": { window: 60, max: 5 },
    },
  },

  plugins: [
    twoFactor({
      issuer: config.STORE_NAME,
      // The 2FA challenge after a correct password is valid for 5 minutes.
      twoFactorCookieMaxAge: CODE_MINUTES * 60,
      // Sign-in codes sent by email or text message, for staff who chose one of those.
      otpOptions: {
        period: CODE_MINUTES,
        digits: 6,
        storeOTP: "hashed",
        // Wrong guesses allowed per code before a new one must be sent.
        allowedAttempts: 5,
        sendOTP: async ({ user, otp }) => {
          const { method, phoneNumber } = await getTwoFactorState(user.id);
          // Each person gets codes only through the method they set up. In particular,
          // authenticator users never get one by email or SMS.
          if (method !== "email" && method !== "sms") {
            console.warn(`[auth] refused to send a sign-in code to ${user.email}: their method is ${method ?? "not set up"}`);
            return;
          }
          await deliverCode({ name: user.name, email: user.email, phoneNumber }, method, otp, "sign-in");
        },
      },
    }),
    // Must come after twoFactor: see signInHooks.
    signInHooks,
  ],

  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          // Block sessions for disabled or not-yet-activated staff, whatever the route.
          const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { status: true } });
          if (!user || user.status !== "ACTIVE") {
            throw new APIError("UNAUTHORIZED", { message: GENERIC_LOGIN_ERROR });
          }
          return { data: { ...session, lastActiveAt: new Date() } };
        },
      },
    },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        const email = normalizeEmail(ctx.body?.email);
        const info = clientInfo(ctx.headers);
        const throttle = await prisma.loginThrottle.findUnique({ where: { email } });
        if (throttle?.lockedUntil && throttle.lockedUntil > new Date()) {
          const minutes = Math.ceil((throttle.lockedUntil.getTime() - Date.now()) / 60_000);
          await audit({ action: "SIGN_IN_BLOCKED", email, ...info, metadata: { reason: "locked" } });
          throw new APIError("TOO_MANY_REQUESTS", {
            message: `Too many failed attempts. This account is locked for ${minutes} more minute${minutes === 1 ? "" : "s"}.`,
          });
        }
        const user = await prisma.user.findUnique({ where: { email }, select: { id: true, status: true } });
        if (user && user.status === "DISABLED") {
          await audit({ action: "SIGN_IN_BLOCKED", email, targetId: user.id, ...info, metadata: { reason: "disabled" } });
          throw new APIError("UNAUTHORIZED", { message: GENERIC_LOGIN_ERROR });
        }
      }

      // "otp" here would turn two-step sign-in on without checking any code, and turning it
      // off would skip it entirely. Email and SMS are set up through /api/me/two-factor, which
      // first proves the inbox or phone works; nobody can switch two-step sign-in off.
      if (ctx.path === "/two-factor/enable" && ctx.body?.method === "otp") {
        throw new APIError("BAD_REQUEST", { code: "USE_ME_TWO_FACTOR", message: "Set up email or SMS codes from your profile." });
      }
      if (ctx.path === "/two-factor/disable" && config.REQUIRE_2FA) {
        throw new APIError("FORBIDDEN", { code: "TWO_FACTOR_REQUIRED", message: "Two-step sign-in is required for every staff account." });
      }

      if (ctx.path === "/sign-out") {
        // Capture who is signing out before the session disappears.
        const session = await getSessionFromCtx(ctx).catch(() => null);
        if (session) {
          await audit({ action: "SIGN_OUT", actorId: session.user.id, email: session.user.email, ...clientInfo(ctx.headers) });
        }
      }
    }),

    after: createAuthMiddleware(async (ctx) => {
      // /sign-in/email is audited by the signInHooks plugin, which runs after twoFactor.
      const failed = isFailure(ctx.context.returned);
      const info = clientInfo(ctx.headers);

      switch (ctx.path) {
        case "/two-factor/verify-totp":
        case "/two-factor/verify-otp":
        case "/two-factor/verify-backup-code": {
          const newSession = ctx.context.newSession;
          const method = ctx.path.endsWith("totp") ? "totp" : ctx.path.endsWith("otp") ? "email-or-sms" : "backup-code";
          if (failed) {
            await audit({ action: "SIGN_IN_2FA_FAILED", ...info, metadata: { method } });
            return;
          }
          // During sign-in the browser carries the short-lived two_factor challenge cookie.
          const isSignIn = /(^|;\s*)(__Secure-)?backoffice\.two_factor=/.test(ctx.headers?.get("cookie") ?? "");
          if (isSignIn && newSession) {
            // Verifying a code during sign-in.
            await markSignedIn(newSession.user.id, newSession.user.email, info);
          } else if (method === "totp") {
            // First authenticator code while setting up, or switching to, an authenticator app.
            // (Email and SMS are set up through /api/me/two-factor instead.)
            const session = await getSessionFromCtx(ctx).catch(() => null);
            if (session) await recordMethodChange(session.user.id, "totp", null, ctx.headers);
          }
          return;
        }

        case "/revoke-sessions":
        case "/revoke-other-sessions":
        case "/revoke-session": {
          if (failed) return;
          const session = await getSessionFromCtx(ctx).catch(() => null);
          await audit({
            action: ctx.path === "/revoke-session" ? "SESSION_REVOKED" : "SIGN_OUT_EVERYWHERE",
            actorId: session?.user.id,
            email: session?.user.email,
            ...info,
            metadata: { route: ctx.path },
          });
          return;
        }

        case "/change-password": {
          if (failed) return;
          const session = await getSessionFromCtx(ctx).catch(() => null);
          await audit({ action: "PASSWORD_CHANGED", actorId: session?.user.id, email: session?.user.email, ...info });
          return;
        }

        case "/request-password-reset": {
          await audit({ action: "PASSWORD_RESET_REQUESTED", email: normalizeEmail(ctx.body?.email), ...info });
          return;
        }
      }
    }),
  },
});

export type AuthSession = typeof auth.$Infer.Session;
