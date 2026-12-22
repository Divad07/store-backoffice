import { Controller, Get, HttpException, Post } from "@nestjs/common";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { aiConnected, pingAi } from "../catalog/product-text.js";
import { config } from "../config.js";
import { deliver } from "../mail/mailer.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreName } from "./store-settings.js";

const DAY_MS = 86_400_000;
/** A test sends a real email or uses the AI account, so one person can only try every so often. */
const TEST_EVERY_MS = 30_000;
const lastTest = new Map<string, number>();
function oncePer(key: string) {
  const now = Date.now();
  const last = lastTest.get(key) ?? 0;
  if (now - last < TEST_EVERY_MS) {
    throw new HttpException({ code: "TEST_TOO_SOON", message: `You just tried this. Wait ${Math.ceil((TEST_EVERY_MS - (now - last)) / 1000)} seconds before trying again.` }, 429);
  }
  lastTest.set(key, now);
}
/** A readable reason, without anything that came from the server's configuration. */
const reasonOf = (err: unknown) => {
  const response = err instanceof HttpException ? err.getResponse() : null;
  if (response && typeof response === "object" && "message" in response) return String(response.message);
  return err instanceof Error ? err.message : "Something went wrong.";
};

/**
 * Settings → Billing: the services the back office uses and that bill the store themselves, whether each is set up, and a way to try it.
 * Keys and secrets never leave the server: the screen only learns whether they are set. They are changed in the server's .env.
 */
@Controller("services")
export class ServicesController {
  @Get()
  @RequirePermission("settings", "edit")
  async status() {
    const since = new Date(Date.now() - 7 * DAY_MS);
    const [aiUsed, failed, waiting] = await Promise.all([
      prisma.auditLog.count({ where: { action: "PRODUCT_TEXT_REQUESTED", createdAt: { gte: new Date(Date.now() - DAY_MS) } } }),
      prisma.emailMessage.count({ where: { status: { in: ["FAILED", "BOUNCED"] }, createdAt: { gte: since } } }),
      prisma.emailMessage.count({ where: { status: { in: ["QUEUED", "SENDING"] } } }),
    ]);
    const sending = config.MAIL_DRIVER === "resend";
    return {
      email: {
        provider: sending ? "resend" : "console",
        /** Resend is chosen but has no key: emails wait in the queue. */
        ready: !sending || Boolean(config.RESEND_API_KEY),
        from: config.MAIL_FROM,
        campaignFrom: config.CAMPAIGN_MAIL_FROM || config.MAIL_FROM,
        /** Deliveries, bounces and clicks come back from Resend. */
        tracking: sending && Boolean(config.RESEND_WEBHOOK_SECRET),
        failedLastWeek: failed,
        waiting,
      },
      ai: { ready: aiConnected, model: config.AI_MODEL, dailyLimit: config.AI_DAILY_LIMIT, usedToday: aiUsed },
      sms: { provider: config.SMS_DRIVER },
    };
  }

  /** Sends one email straight to the person asking, outside the queue, and says what happened. */
  @Post("email/test")
  @RequirePermission("settings", "edit")
  async testEmail(@CurrentStaff() me: StaffContext) {
    oncePer(`email:${me.user.id}`);
    const store = await getStoreName();
    try {
      await deliver({
        to: me.user.email,
        subject: `Test email from ${store}`,
        text: `This is a test from Settings → Billing in the ${store} back office.\n\nIf you can read it, emails to customers and staff can be sent.`,
      });
      return { ok: true, provider: config.MAIL_DRIVER, to: me.user.email };
    } catch (err) {
      return { ok: false, provider: config.MAIL_DRIVER, to: me.user.email, message: reasonOf(err) };
    }
  }

  @Post("ai/test")
  @RequirePermission("settings", "edit")
  async testAi(@CurrentStaff() me: StaffContext) {
    oncePer(`ai:${me.user.id}`);
    try {
      await pingAi();
      return { ok: true, model: config.AI_MODEL };
    } catch (err) {
      return { ok: false, model: config.AI_MODEL, message: reasonOf(err) };
    }
  }
}
