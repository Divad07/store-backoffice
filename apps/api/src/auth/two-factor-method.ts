import { audit, clientInfo } from "../audit/audit.js";
import { sendMail } from "../mail/mailer.js";
import { prisma } from "../prisma/prisma.js";
import { sendSms } from "../sms/sms.js";
import { getStoreName } from "../store/store-settings.js";

/**
 * How a staff member gets their sign-in code. Each person uses exactly one, chosen
 * on first sign-in and changeable from their profile.
 * - "email": a code emailed at each sign-in.
 * - "sms":   a code texted to their verified mobile number.
 * - "totp":  a code from an authenticator app. Never sent by email or SMS, so neither
 *            an inbox nor a phone number alone is enough to sign in.
 */
export const TWO_FACTOR_METHODS = ["email", "sms", "totp"] as const;
export type TwoFactorMethod = (typeof TWO_FACTOR_METHODS)[number];

export const METHOD_LABEL: Record<TwoFactorMethod, string> = {
  email: "a code sent by email",
  sms: "a code sent by text message",
  totp: "an authenticator app",
};

/** Codes sent by email or SMS (sign-in and method changes) last this long. */
export const CODE_MINUTES = 5;

export interface TwoFactorState {
  method: TwoFactorMethod | null;
  phoneNumber: string | null;
}

/** The method this person set up, or null if two-step sign-in is off. */
export async function getTwoFactorState(userId: string): Promise<TwoFactorState> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { twoFactorEnabled: true, twoFactorMethod: true, phoneNumber: true } });
  if (!user?.twoFactorEnabled) return { method: null, phoneNumber: null };
  return { method: (user.twoFactorMethod as TwoFactorMethod | null) ?? "email", phoneNumber: user.phoneNumber };
}

/** "+15551234567" -> "•••• 4567", safe to show before someone has finished signing in. */
export const maskPhone = (phone: string | null | undefined) => (phone ? `•••• ${phone.slice(-4)}` : null);

/** Accept "+1 (555) 123-4567" style input; return E.164 ("+15551234567") or null. */
export function normalizePhone(input: string): string | null {
  const cleaned = input.trim().replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}

/** Send a 6-digit code by email or SMS. */
export async function deliverCode(
  to: { name: string; email: string; phoneNumber?: string | null },
  channel: "email" | "sms",
  code: string,
  purpose: "sign-in" | "change",
) {
  const storeName = await getStoreName();
  if (channel === "sms") {
    if (!to.phoneNumber) throw new Error("No phone number to text the code to");
    const what = purpose === "sign-in" ? "sign-in code" : "code to confirm this number";
    await sendSms(to.phoneNumber, `${storeName} back office ${what}: ${code}. Expires in ${CODE_MINUTES} min. Never share it.`);
    return;
  }
  await sendMail({
    to: to.email,
    subject: purpose === "sign-in" ? `[${storeName}] Your back office sign-in code` : `[${storeName}] Confirm your sign-in method`,
    text:
      `Hi ${to.name},\n\n` +
      (purpose === "sign-in" ? `Your sign-in code is: ${code}\n\n` : `Your code to confirm sign-in codes by email is: ${code}\n\n`) +
      `It works once and expires in ${CODE_MINUTES} minutes. Never share it: store staff will never ask for it.\n\n` +
      (purpose === "sign-in"
        ? `If you didn't just try to sign in, someone may know your password. Change it from your profile and tell the store owner.`
        : `If you didn't ask for this, change your password from your profile and tell the store owner.`),
  });
}

/**
 * Save a newly confirmed method, audit it, and, when it replaces an earlier method,
 * tell the person by email so an unexpected change doesn't go unnoticed.
 */
export async function recordMethodChange(
  userId: string,
  to: TwoFactorMethod,
  phoneNumber: string | null,
  headers?: Parameters<typeof clientInfo>[0],
) {
  const before = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true, email: true, twoFactorMethod: true, phoneNumber: true },
  });
  // Read the column, not twoFactorEnabled: when an authenticator app is set up for the first
  // time, Better Auth has already turned twoFactorEnabled on before this runs.
  const from = before.twoFactorMethod as TwoFactorMethod | null;

  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: true, twoFactorMethod: to, phoneNumber: to === "sms" ? phoneNumber : null } }),
    // Leaving the authenticator app: its secret and backup codes must stop working.
    ...(to === "totp" ? [] : [prisma.twoFactor.deleteMany({ where: { userId } })]),
  ]);

  const info = clientInfo(headers);
  if (!from) {
    await audit({ action: "TWO_FACTOR_ENABLED", actorId: userId, email: before.email, ...info, metadata: { method: to } });
    return;
  }
  if (from === to && before.phoneNumber === phoneNumber) return;
  await audit({ action: "TWO_FACTOR_METHOD_CHANGED", actorId: userId, email: before.email, ...info, metadata: { from, to } });

  const storeName = await getStoreName();
  await sendMail({
    to: before.email,
    subject: `[${storeName}] Your sign-in method was changed`,
    text:
      `Hi ${before.name},\n\nYour back office account now signs in with ${METHOD_LABEL[to]}` +
      (to === "sms" ? ` (${maskPhone(phoneNumber)})` : "") +
      ` instead of ${METHOD_LABEL[from]}.\n\n` +
      `If you didn't make this change, tell the store owner right away.`,
  });
}
